import { test, expect } from "../../frontend/node_modules/@playwright/test";

test("connect cards without dragging and reload the actual Home Assistant branches", async ({
  page,
}, info) => {
  const phone = info.project.name === "mobile";
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Brukernavn", { exact: true }).fill("tester");
  await page
    .getByLabel("Passord", { exact: true })
    .fill("test-password-not-for-live");
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
  const navigation = page.getByRole("navigation", { name: "Hovedmeny" });
  await expect(navigation).toBeVisible();
  const session = await (await page.request.get("/api/session")).json();
  const config = {
    alias: "Kveldslys i gangen",
    mode: "single",
    triggers: [
      { trigger: "state", entity_id: "binary_sensor.front_door", to: "on" },
      { trigger: "sun", event: "sunset" },
    ],
    conditions: [
      { condition: "time", after: "18:00:00" },
      { condition: "sun", after: "sunset" },
    ],
    actions: [
      {
        action: "light.turn_on",
        target: { entity_id: "light.living_pendant" },
        data: { brightness_pct: 45 },
      },
      {
        action: "light.turn_off",
        target: { entity_id: "light.living_pendant" },
      },
      { delay: 30 },
    ],
  };
  const response = await page.request.post("/api/manage/automations", {
    headers: {
      "X-CSRF-Token": session.csrf,
      Origin: new URL(page.url()).origin,
    },
    data: { config },
  });
  expect(response.ok()).toBe(true);
  const saved = await response.json();
  const url = `/api/manage/automations/${saved.id}`;
  const read = async () => (await (await page.request.get(url)).json()).config;
  await navigation
    .getByRole("button", { name: "Automasjoner", exact: true })
    .click();
  const open = async () => {
    await page
      .locator(".automation-item")
      .filter({ hasText: config.alias })
      .last()
      .getByRole("button", { name: "Rediger", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Fri arbeidsflate", exact: true })
      .click();
  };
  await open();
  const studio = page.locator(".flow-studio");
  const viewport = studio.locator(".canvas-viewport");
  const fit = async () => {
    // ResizeObserver updates the phone stack on the frame after a resize.
    for (const area of [studio, viewport]) {
      await expect
        .poll(() => area.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
    }
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const snap = async (key: string) =>
    page.screenshot({
      path: info.outputPath(key + ".png"),
      animations: "disabled",
      scale: "css",
    });
  await expect(studio.locator(".canvas-node")).toHaveCount(7);
  if (phone) {
    await expect(studio).toHaveAttribute("data-phone-stack", "true");
    await fit();
    const positions = await studio
      .locator(".canvas-node")
      .evaluateAll((cards) => cards.map((el) => el.getBoundingClientRect()));
    positions
      .slice(1)
      .forEach((box, i) =>
        expect(box.top).toBeGreaterThan(positions[i].bottom),
      );
    await expect(studio.locator(".flow-or")).toHaveText("eller");
    await snap("start");
    // A swipe that starts on the card body scrolls the stack without moving
    // the card or opening its editor.
    const cdp = await page.context().newCDPSession(page);
    const card = await studio
      .locator(".canvas-conditions .canvas-node-content")
      .first()
      .boundingBox();
    const touch = (y: number) => [{ x: card!.x + 82, y: card!.y + 30 - y }];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: touch(0),
    });
    for (const y of [40, 75, 105, 128, 148, 166, 170])
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: touch(y),
      });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect
      .poll(() => viewport.evaluate((el) => el.scrollTop))
      .toBeGreaterThan(40);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await button("Visningsvalg").click();
    await button("Loddrett flyt").click();
    await expect(studio).not.toHaveAttribute("data-phone-stack", "true");
    await button("Visningsvalg").click();
    await button("Loddrett flyt").click();
    await expect(studio).toHaveAttribute("data-phone-stack", "true");
    await fit();
  }
  if (!phone) {
    const first = studio
      .locator(".canvas-conditions")
      .first()
      .locator(".canvas-port.out");
    const second = studio
      .locator(".canvas-conditions")
      .last()
      .locator(".canvas-port.in");
    await first.dragTo(second);
    await expect(button("Bekreft kobling")).toBeVisible();
    await expect(button("Minst ett")).toHaveAttribute("aria-pressed", "true");
    await button("Avbryt kobling").click();
  }
  await button("Legg til forgrening").click();
  await snap("paths");
  await page.getByRole("button", { name: /Flervalg/ }).click();
  await expect(button("Legg til et valg")).toBeVisible();
  const dialog = page.getByRole("dialog", { name: "Tilpass steget" });
  const option = dialog.getByRole("region", { name: "Valg 1", exact: true });
  await option
    .getByRole("button", { name: "Legg til krav", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Hva vil du legge til?" })
    .getByRole("button", { name: /Starthendelse/ })
    .click();
  const done = button("Ferdig med steget");
  await expect(done).toBeDisabled();
  const events = dialog.locator(".flow-event-choices");
  await events.getByRole("button", { name: /Ytterdør/ }).click();
  await events.getByRole("button", { name: /Solen går ned/ }).click();
  await expect(events.locator('[aria-pressed="true"]')).toHaveCount(2);
  await snap("event-choices");
  await done.click();
  await expect(option).toContainText("Ytterdør eller Solen går ned");
  await button("Forkast endringer i steget").click();
  await expect(studio.locator(".canvas-node")).toHaveCount(7);
  const link = async (from: string, mode: string, target: string) => {
    await button("Koble kort").click();
    await studio
      .getByLabel("Koble fra kort", { exact: true })
      .selectOption(from);
    await button(mode).click();
    await studio
      .getByLabel("Koble til kort", { exact: true })
      .selectOption(target);
    const confirm = button("Bekreft kobling");
    await expect(confirm).toBeEnabled();
    if (phone) {
      await expect(confirm).toBeInViewport({ ratio: 0.98 });
      await fit();
    }
    await snap(mode);
    await confirm.click();
  };
  await link('["conditions",0]', "Minst ett", '["conditions",1]');
  await expect(studio.locator(".canvas-conditions")).toHaveCount(1);
  await button("Angre").click();
  await expect(studio.locator(".canvas-conditions")).toHaveCount(2);
  await button("Gjør om").click();
  await expect(studio.locator(".canvas-conditions")).toHaveCount(1);
  await link('["conditions",0]', "Hvis ja", '["actions",0]');
  await link('["actions",0]', "Hvis nei", '["actions",1]');
  await link('["triggers",0]', "Kun ved denne", '["actions",1]');
  await expect(studio.locator(".canvas-actions")).toHaveCount(2);
  await expect(studio.locator(".canvas-actions").last()).toContainText(
    "Ytterdør",
  );
  await expect(studio.locator(".canvas-actions").first()).toContainText(
    "Slå av",
  );
  expect((await read()).actions).toEqual(config.actions);
  await studio
    .locator(".canvas-connection-status")
    .getByRole("button", { name: "Lukk" })
    .click();
  if (phone) await viewport.evaluate((el) => (el.scrollTop = el.scrollHeight));
  else await button("Vis hele flyten").click();
  await snap("branches");
  const save = page.waitForResponse(
    (r) => r.url().endsWith(url) && r.request().method() === "PUT",
  );
  await button("Lagre flyten").click();
  expect((await save).ok()).toBe(true);
  const savedConfig = await read();
  expect(savedConfig.triggers[0].id).toBeTruthy();
  expect(savedConfig.triggers[1]).toEqual(config.triggers[1]);
  expect(savedConfig.conditions).toEqual([]);
  expect(savedConfig.actions).toEqual([
    {
      if: [{ condition: "or", conditions: config.conditions }],
      then: [config.actions[0]],
      else: [config.actions[1]],
    },
    {
      if: [{ condition: "trigger", id: savedConfig.triggers[0].id }],
      then: [config.actions[2]],
      else: [],
    },
  ]);
  await button("Vanlig størrelse").click();
  await button("Alle automasjoner").click();
  await expect(studio).toHaveCount(0);
  await open();
  await expect(studio.locator(".canvas-actions").last()).toContainText(
    "Ytterdør",
  );
  if (phone) {
    await page.setViewportSize({ width: 320, height: 568 });
    await fit();
    await snap("small");
  }
  await studio.locator(".canvas-actions .canvas-node-content").last().click();
  await dialog
    .getByRole("button", { name: /Rediger steg: Startet av/ })
    .click();
  await expect(events.locator('[aria-pressed="true"]')).toHaveCount(1);
  await events.getByRole("button", { name: /Solen går ned/ }).click();
  await done.click();
  await done.click();
  await expect(studio.locator(".canvas-actions").last()).toContainText(
    "Solen går ned",
  );
  const resave = page.waitForResponse(
    (r) => r.url().endsWith(url) && r.request().method() === "PUT",
  );
  await button("Lagre flyten").click();
  expect((await resave).ok()).toBe(true);
  const updated = await read();
  expect(updated.triggers[1].id).toBeTruthy();
  expect(updated.actions[1].if[0].id).toEqual(
    updated.triggers.map((item: { id: string }) => item.id),
  );
});
