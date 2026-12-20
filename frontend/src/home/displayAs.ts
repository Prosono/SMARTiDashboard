import type { Control } from "../types";
import { equipmentAssets } from "./equipmentAssets";
import { mediaPictures } from "./mediaDeviceArtwork";

type DisplayControl = Pick<Control, "domain" | "attributes"> &
  Partial<Pick<Control, "state">>;

const switches = [
  "switch",
  "bulb",
  "plug",
  "charger",
  "panel-heater",
  "water-heater",
  "air-conditioner",
  "fan",
  "washing-machine",
  "tumble-dryer",
  "dishwasher",
  "refrigerator",
] as const;

// Only offer presentations with the same type of input. A binary choice
// represents both states, never a fixed illustration of an active sensor.
const choices = {
  binary_sensor: [
    "movement",
    "presence",
    "tamper",
    "motion",
    "contact",
    "window",
    "smoke",
    "leak",
  ],
  sensor: [
    "temperature-sensor",
    "humidity-sensor",
    "environment",
    "meter",
    "battery",
    "data",
    "money",
    "backup",
    "air-conditioner",
    "presence",
  ],
  light: [
    "bulb",
    "pendant",
    "ceiling",
    "floor",
    "desk",
    "strip",
    "spot",
    "outdoor",
    "track",
  ],
  switch: switches,
  input_boolean: switches,
  cover: ["blind", "roller", "curtain", "awning", "garage"],
  climate: ["thermostat", "air-conditioner", "panel-heater"],
} as const;

type DisplayKind = (typeof choices)[keyof typeof choices][number];
const labels = new Map<string, { nb: string; en: string }>(
  equipmentAssets.map(({ kind, nb, en }) => [kind, { nb, en }]),
);
labels.set("pendant", { nb: "Pendel", en: "Pendant" });
labels.set("plug", { nb: "Stikkontakt", en: "Socket" });
labels.set("contact", { nb: "Dørkontakt", en: "Door contact" });
labels.set("window", { nb: "Vindu", en: "Window" });
labels.set("movement", { nb: "Bevegelse", en: "Motion" });
labels.set("motion", { nb: "Bevegelsesdetektor", en: "Motion detector" });

function options(domain: string): readonly DisplayKind[] | undefined {
  return Object.hasOwn(choices, domain)
    ? choices[domain as keyof typeof choices]
    : undefined;
}

export function displayAsChoices(c: Control) {
  const auto = { id: "auto", nb: "Automatisk", en: "Automatic" };
  if (c.domain === "media_player") return [auto, ...mediaPictures];
  const kinds = options(c.domain);
  if (!kinds) return [];
  return [auto, ...kinds.map((id) => ({ id, ...labels.get(id)! }))];
}

const alarmClasses = new Set([
  "smoke",
  "gas",
  "carbon_monoxide",
  "moisture",
  "safety",
  "problem",
  "tamper",
  "glass_break",
]);

/** The override is presentation metadata only. An actual alarm always takes precedence. */
export function displayKind(c: DisplayControl, state: unknown = c.state) {
  const id = c.attributes.smarti_display_as;
  if (!id || id === "auto") return undefined;
  if (
    c.domain === "binary_sensor" &&
    state === "on" &&
    alarmClasses.has(String(c.attributes.device_class))
  )
    return undefined;
  return options(c.domain)?.find((kind) => kind === id);
}

const binaryClasses: Partial<Record<DisplayKind, string>> = {
  movement: "motion",
  motion: "motion",
  presence: "occupancy",
  tamper: "tamper",
  contact: "door",
  window: "window",
  smoke: "smoke",
  leak: "moisture",
};

export function binaryDisplayClass(
  c: DisplayControl,
  state: unknown = c.state,
): string {
  const kind = c.domain === "binary_sensor" && displayKind(c, state);
  return (
    (kind && binaryClasses[kind]) || String(c.attributes.device_class || "")
  );
}
