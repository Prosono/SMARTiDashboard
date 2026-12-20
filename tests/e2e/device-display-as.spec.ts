import {
  expect,
  test,
  type Page,
} from "../../frontend/node_modules/@playwright/test";
import { deviceRow, deviceSearch } from "./deviceNavigation";

test.use({ storageState: { cookies: [], origins: [] } });

async function openDoor(page: Page) {
  await page
    .getByRole("navigation", { name: "Hovedmeny" })
    .getByRole("button", { name: "Enheter", exact: true })
    .click();
  await deviceSearch(page).fill("Ytterdør");
  await deviceRow(page, "Ytterdør").click();
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Brukernavn", { exact: true }).fill("tester");
  await page
    .getByLabel("Passord", { exact: true })
    .fill("test-password-not-for-live");
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
});

test("Vis som previews without writing, saves the selected appearance and restores the automatic image", async ({
  page,
}) => {
  await openDoor(page);

  const writes: unknown[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "PATCH" &&
      request
        .url()
        .endsWith("/api/controls/binary_sensor.front_door/appearance")
    )
      writes.push(request.postDataJSON());
  });
  const action = page.getByRole("button", { name: "Vis som", exact: true });
  const picker = page.getByRole("dialog", { name: "Vis som", exact: true });
  const photo = page.locator(".device-workspace-detail-art img");
  const automatic = picker.getByRole("radio", {
    name: "Automatisk",
    exact: true,
  });
  const motion = picker.getByRole("radio", { name: "Bevegelse", exact: true });
  const save = picker.getByRole("button", { name: "Lagre", exact: true });

  await expect(photo).toHaveAttribute("src", /\/contact\.webp$/);
  await action.click();
  await expect(automatic).toBeChecked();
  await expect(save).toBeDisabled();
  await expect(picker.getByRole("radio", { name: "Lyspære" })).toHaveCount(0);
  for (const kind of ["movement", "presence", "tamper"]) {
    for (const suffix of ["", "-idle"]) {
      const image = picker.locator(`img[src$="/${kind}${suffix}.webp"]`);
      await expect(image).toBeVisible();
      await expect
        .poll(() =>
          image.evaluate((node: HTMLImageElement) => node.naturalWidth),
        )
        .toBeGreaterThan(0);
    }
  }
  await motion.check();
  await expect(save).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(picker).not.toBeVisible();
  await expect(action).toBeVisible();
  expect(writes).toEqual([]);

  await action.click();
  await expect(automatic).toBeChecked();
  await motion.check();
  await save.click();
  await expect(photo).toHaveAttribute("src", /\/movement-idle\.webp$/);
  await expect(action).toHaveAccessibleDescription("Bevegelse");
  await page.reload();
  await openDoor(page);
  await expect(photo).toHaveAttribute("src", /\/movement-idle\.webp$/);
  await action.click();
  await expect(motion).toBeChecked();
  await automatic.check();
  await save.click();
  await expect(photo).toHaveAttribute("src", /\/contact\.webp$/);
  expect(writes).toEqual([{ display_as: "movement" }, { display_as: "auto" }]);
});

test("a shared sensor picture changes without modifying the temperature or its unit", async ({
  page,
}) => {
  await page
    .getByRole("navigation", { name: "Hovedmeny" })
    .getByRole("button", { name: "Enheter", exact: true })
    .click();
  await deviceSearch(page).fill("Temperatur");
  await deviceRow(page, "Temperatur").click();
  const reading = page.locator(".device-workspace-detail-status");
  const photo = page.locator(".device-workspace-detail-art img");
  const picker = page.getByRole("dialog", { name: "Vis som", exact: true });
  await expect(reading).toHaveText(/19[.,]8\s*°C/);
  for (const [choice, file] of [
    ["Fuktighetsmåler", "humidity-sensor"],
    ["Automatisk", "temperature-sensor"],
  ]) {
    await page.getByRole("button", { name: "Vis som", exact: true }).click();
    await picker.getByRole("radio", { name: choice, exact: true }).check();
    await picker.getByRole("button", { name: "Lagre", exact: true }).click();
    await expect(picker).not.toBeVisible();
    await expect(photo).toHaveAttribute(
      "src",
      new RegExp("/" + file + "\\.webp$"),
    );
    await expect(reading).toHaveText(/19[.,]8\s*°C/);
  }
});
