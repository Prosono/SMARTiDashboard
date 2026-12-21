import {
  test,
  expect,
  type Page,
} from "../../frontend/node_modules/@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

async function openBuilder(page: Page) {
  let layout = { revision: 0, items: [], group_by_room: false };
  const commands: { entity: string; action: string; confirmed: boolean }[] = [];
  await page.route("**/api/home/experience", (route) =>
    route.fulfill({ json: { mode: "advanced" } }),
  );
  await page.route("**/api/home/layout/overview*", (route) => {
    if (route.request().method() === "PUT")
      layout = {
        ...route.request().postDataJSON(),
        revision: layout.revision + 1,
      };
    return route.fulfill({ json: layout });
  });
  await page.route("**/api/home", async (route) => {
    const response = await route.fetch();
    const home = await response.json();
    home.controls.push({
      id: "input_button.test",
      entity_id: "input_button.test",
      name: "Testknapp",
      domain: "input_button",
      attributes: {},
      area_id: "living",
      diagnostic: false,
      availability: "available",
      state: "unknown",
      capabilities: [{ kind: "button", actions: ["press"] }],
    });
    return route.fulfill({ response, json: home });
  });
  await page.route("**/api/controls/*/commands", (route) => {
    commands.push({
      entity: new URL(route.request().url()).pathname.split("/").at(-2),
      ...route.request().postDataJSON(),
    });
    return route.fulfill({ json: { status: "state_updated" } });
  });
  await page.goto("/");
  await page.getByLabel("Brukernavn", { exact: true }).fill("tester");
  await page
    .getByLabel("Passord", { exact: true })
    .fill("test-password-not-for-live");
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
  await page
    .getByRole("button", { name: "Rediger oppsett", exact: true })
    .click();
  const canvas = page.locator(".home-canvas");
  const dialog = page.getByRole("dialog", {
    name: "Legg til kort",
    exact: true,
  });
  const add = async (entity: string, title: string) => {
    await canvas
      .getByRole("button", { name: "Legg til kort", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Knapp", exact: true }).click();
    await expect(
      dialog.locator('[data-entity="sensor.bedroom_temperature"]'),
    ).toHaveCount(0);
    await dialog.locator(`[data-entity="${entity}"]`).click();
    await dialog
      .getByRole("textbox", { name: "Navn på kortet", exact: true })
      .fill(title);
  };
  const place = async () => {
    await dialog
      .getByRole("button", { name: "Legg til kort", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
  };
  return { commands, add, place, canvas, dialog, layout: () => layout };
}

test("buttons are inert in the picker, execute the saved action once and confirm pressing a real button", async ({
  page,
}) => {
  const { commands, add, place, canvas, dialog, layout } =
    await openBuilder(page);
  await add("light.kitchen", "Slukk kjøkkenet");
  await dialog
    .getByRole("combobox", { name: "Handling ved trykk" })
    .selectOption("turn_off");
  await dialog.locator(".dashboard-button-card").dispatchEvent("click");
  await place();
  await add("input_button.test", "Ring på");
  await expect(
    dialog.getByRole("combobox", { name: "Handling ved trykk" }),
  ).toHaveValue("press");
  await place();
  await canvas.getByRole("button", { name: "Lagre", exact: true }).click();
  await expect(canvas.locator(".dashboard-button-card")).toHaveCount(2);
  expect(commands).toEqual([]);
  expect(layout().items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        config: expect.objectContaining({
          type: "button",
          button_action: "turn_off",
          sources: ["light.kitchen"],
        }),
      }),
      expect.objectContaining({
        config: expect.objectContaining({
          type: "button",
          button_action: "press",
          sources: ["input_button.test"],
        }),
      }),
    ]),
  );
  await page.reload();
  const light = canvas.getByRole("button", { name: /Slukk kjøkkenet/ });
  await light.click();
  await expect(light).toContainText("Oppdatert");
  expect(commands).toEqual([
    { entity: "light.kitchen", action: "turn_off", confirmed: false },
  ]);
  const press = canvas.getByRole("button", { name: /Ring på/ });
  await press.click();
  const confirmation = page.getByRole("dialog", { name: "Bekreft handling" });
  await expect(confirmation).toContainText("input_button.test");
  await confirmation
    .getByRole("button", { name: "Avbryt", exact: true })
    .click();
  expect(commands).toHaveLength(1);
  await press.click();
  await confirmation
    .getByRole("button", { name: "Bekreft", exact: true })
    .click();
  await expect(press).toContainText("Oppdatert");
  expect(commands[1]).toEqual({
    entity: "input_button.test",
    action: "press",
    confirmed: true,
  });
  expect(commands).toHaveLength(2);
});

test("a saved button stays inert when control permissions are withdrawn", async ({
  page,
}) => {
  const { commands, add, place, canvas } = await openBuilder(page);
  await add("light.kitchen", "Arbeidslys");
  await place();
  await canvas.getByRole("button", { name: "Lagre", exact: true }).click();
  await expect(canvas.locator(".dashboard-button-card")).toHaveCount(1);
  await page.route("**/api/home", async (route) => {
    const response = await route.fetch();
    const home = await response.json();
    for (const c of home.controls) c.capabilities = [];
    return route.fulfill({ response, json: home });
  });
  await page.reload();
  const control = canvas.getByRole("button", { name: /Arbeidslys/ });
  await expect(control).toBeDisabled();
  await expect(control).toContainText("Kun visning");
  expect(commands).toEqual([]);
});
