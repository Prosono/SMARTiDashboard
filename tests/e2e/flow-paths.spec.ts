import { test, expect } from "../../frontend/node_modules/@playwright/test";

test("edit named paths, their priority, any/all, else and parallel runs on the phone and desktop", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByLabel("Brukernavn", { exact: true }).fill("tester");
  await page
    .getByLabel("Passord", { exact: true })
    .fill("test-password-not-for-live");
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
  const navigation = page.getByRole("navigation", { name: "Hovedmeny" });
  await expect(navigation).toBeVisible();
  const session = await (await page.request.get("/api/session")).json();
  const original = {
    alias: "Kveld hjemme",
    conditions: [
      { condition: "time", after: "18:00:00" },
      { condition: "sun", after: "sunset" },
    ],
    sequence: [
      {
        action: "light.turn_on",
        target: { entity_id: "light.living_pendant" },
        data: { brightness_pct: 45, transition: 2 },
        continue_on_error: true,
      },
    ],
  };
  const config = {
    alias: `Kveldslys med valg ${info.project.name} ${Date.now()}`,
    mode: "single",
    triggers: [{ trigger: "sun", event: "sunset" }],
    conditions: [],
    actions: [
      { choose: [original] },
      { if: { condition: "sun", after: "sunset" }, then: [{ delay: 15 }] },
      {
        parallel: [{ sequence: [{ delay: 1 }] }, { sequence: [{ delay: 2 }] }],
      },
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
  await navigation
    .getByRole("button", { name: "Automasjoner", exact: true })
    .click();
  await page
    .locator(".automation-item")
    .filter({ hasText: config.alias })
    .getByRole("button", { name: "Rediger", exact: true })
    .click();
  const flow = page.locator(".flow-designer").first();
  const dialog = page.getByRole("dialog", {
    name: "Tilpass steget",
    exact: true,
  });
  const button = (name: string) =>
    dialog.getByRole("button", { name, exact: true });
  const done = button("Ferdig med steget");
  const edit = (name: string) =>
    flow
      .getByRole("button", { name: "Rediger steg: " + name, exact: true })
      .click();
  const pick = async (name: RegExp) => {
    await page
      .getByRole("dialog", { name: "Hva vil du legge til?" })
      .getByRole("button", { name })
      .click();
    await done.click();
  };
  await edit("Velg første vei som passer");
  const body = dialog.locator(".dashboard-settings-content");
  expect(await body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await dialog.getByLabel("Kombiner krav").selectOption("or");
  await expect(dialog.getByLabel("Kombiner krav")).toHaveValue("or");
  await dialog.getByLabel("Kombiner krav").selectOption("and");
  await dialog.getByLabel("Kombiner krav").selectOption("or");
  await dialog.screenshot({
    path: `../artifacts/${info.project.name}-flow-paths.png`,
    animations: "disabled",
  });
  await button("Legg til et valg").click();
  await dialog.getByLabel("Navn på valg 2").fill("Etter solnedgang");
  const second = dialog.getByRole("region", { name: "Valg 2", exact: true });
  await second
    .getByRole("button", { name: "Legg til krav", exact: true })
    .click();
  await pick(/Før eller etter solen/);
  await expect(second).toBeVisible();
  expect(await body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await second
    .getByRole("button", { name: "Legg til handling", exact: true })
    .click();
  await pick(/Vent litt/);
  await button("Flytt valg 2 opp").click();
  await expect(dialog.getByLabel("Navn på valg 1")).toHaveValue(
    "Etter solnedgang",
  );
  await button("Legg til et valg").click();
  await button("Fjern valg 3").click();
  await button("Fjern hele valget").click();
  const fallback = dialog
    .getByRole("region", { name: /Ellers/ })
    .getByRole("button", { name: "Legg til handling", exact: true });
  await fallback.click();
  await pick(/Vent litt/);
  await done.click();
  await edit("Hvis dette stemmer");
  await button("Legg til krav").click();
  await pick(/Innenfor et tidsrom/);
  await expect(dialog.getByLabel("Kombiner krav")).toHaveValue("and");
  await fallback.click();
  await page
    .getByRole("dialog", { name: "Hva vil du legge til?" })
    .getByRole("button", { name: /Vent litt/ })
    .click();
  await button("Forkast endringer i steget").click();
  await expect(
    dialog.getByRole("region", { name: /Ellers/ }).locator(".flow-tree-node"),
  ).toHaveCount(0);
  await fallback.click();
  await pick(/Vent litt/);
  await done.click();
  await edit("Kjør flere løp samtidig");
  await button("Legg til løp").click();
  await dialog.getByLabel("Navn på løp 3").fill("Siste løp");
  await dialog
    .getByRole("region", { name: "Løp 3", exact: true })
    .getByRole("button", { name: "Legg til handling", exact: true })
    .click();
  await pick(/Vent litt/);
  await done.click();
  const save = page.waitForResponse(
    (r) =>
      r.url().endsWith(`/api/manage/automations/${saved.id}`) &&
      r.request().method() === "PUT",
  );
  await page
    .getByRole("button", { name: "Lagre automasjon", exact: true })
    .click();
  expect((await save).ok()).toBe(true);
  const actual = (
    await (await page.request.get(`/api/manage/automations/${saved.id}`)).json()
  ).config;
  expect(actual.actions).toEqual([
    {
      choose: [
        {
          alias: "Etter solnedgang",
          conditions: [{ condition: "sun", after: "sunset" }],
          sequence: [{ delay: 60 }],
        },
        {
          ...original,
          conditions: [{ condition: "or", conditions: original.conditions }],
        },
      ],
      default: [{ delay: 60 }],
    },
    {
      ...config.actions[1],
      if: [
        config.actions[1].if,
        { condition: "time", after: "18:00:00", before: "23:00:00" },
      ],
      else: [{ delay: 60 }],
    },
    {
      parallel: [
        ...config.actions[2].parallel!,
        { alias: "Siste løp", sequence: [{ delay: 60 }] },
      ],
    },
  ]);
});
