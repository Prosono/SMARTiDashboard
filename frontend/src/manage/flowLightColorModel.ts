import type { Control, Home } from "../types";
import {
  flowRecord,
  flowTemplate,
  updateFlowValue,
} from "./flowInspectorModel";

export const lightColors = [
  ["#ff3646", "Rød", "Red"],
  ["#ffb565", "Varm gul", "Warm yellow"],
  ["#00dd84", "Grønn", "Green"],
  ["#2564ff", "Blå", "Blue"],
  ["#c441ff", "Lilla", "Purple"],
];

type Step = Record<string, any>;
const otherColors = [
  "color_temp",
  "color_temp_kelvin",
  "kelvin",
  "rgbw_color",
  "rgbww_color",
  "xy_color",
  "hs_color",
  "color_name",
  "white",
  "profile",
];

function effectsFor(light: Control): string[] {
  const list = light.attributes?.effect_list;
  return Array.isArray(list)
    ? list.filter((v) => typeof v === "string" && v.trim() && !flowTemplate(v))
    : [];
}

export function rgbToHex(rgb: unknown): string | null {
  if (
    !Array.isArray(rgb) ||
    rgb.length !== 3 ||
    !rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
  )
    return null;
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}

// Only offer writes when we know every target. Never infer capabilities from
// one representative light in an area, template or partially resolved group.
export function flowLightOptions(row: Step, home: Pick<Home, "controls">) {
  if ((row.action ?? row.service) !== "light.turn_on") return null;
  if (Object.hasOwn(row, "data") && Object.hasOwn(row, "data_template"))
    return null;
  const key = Object.hasOwn(row, "data_template") ? "data_template" : "data";
  if (row[key] !== undefined && !flowRecord(row[key])) return null;
  const data = row[key] ?? {};
  if (
    row.target !== undefined &&
    (!flowRecord(row.target) ||
      Object.keys(row.target).some((k) => k !== "entity_id"))
  )
    return null;
  const targets = [row.target, row, data].filter(
    (v) => v && Object.hasOwn(v, "entity_id"),
  );
  if (targets.length !== 1) return null;
  const id = targets[0].entity_id;
  const ids = Array.isArray(id) ? id : [id];
  if (!ids.length) return null;
  const lights: Control[] = [];
  for (const id of ids) {
    if (typeof id !== "string" || !id || flowTemplate(id)) return null;
    const light = home.controls.find((c) => c.entity_id === id || c.id === id);
    if (light?.domain !== "light") return null;
    lights.push(light);
  }

  const rgb = rgbToHex(data.rgb_color);
  const color =
    !otherColors.some((k) => Object.hasOwn(data, k)) &&
    (!Object.hasOwn(data, "rgb_color") || rgb !== null) &&
    lights.every((c) =>
      c.capabilities?.some((cap) => cap.actions.includes("set_rgb_color")),
    );
  const hex = color ? rgb : null;
  const effectLists = lights.map((c) => new Set(effectsFor(c)));
  const effects = [...effectLists[0]].filter((name) =>
    effectLists.every((list) => list.has(name)),
  );
  if (Object.hasOwn(data, "effect") && !effects.includes(data.effect))
    effects.length = 0;
  // A second target may lack a previously chosen setting. Keep it until
  // explicitly removed, with no edits to templates or other color models.
  const unsupported: ("rgb_color" | "effect")[] = [];
  if (rgb && !color && !otherColors.some((k) => Object.hasOwn(data, k)))
    unsupported.push("rgb_color");
  if (
    typeof data.effect === "string" &&
    data.effect &&
    !flowTemplate(data.effect) &&
    !effects.length
  )
    unsupported.push("effect");
  if (!color && !effects.length && !unsupported.length) return null;
  return { key, color, hex, effects, unsupported, effect: data.effect ?? "" };
}

export function updateFlowLightOption(
  row: Step,
  options: NonNullable<ReturnType<typeof flowLightOptions>>,
  field: "rgb_color" | "effect",
  value: string,
) {
  const path = [options.key, field];
  if (!value && options.unsupported.includes(field))
    return updateFlowValue(row, path, undefined, true);
  if (field === "rgb_color" ? !options.color : !options.effects.length)
    return row;
  if (!value) return updateFlowValue(row, path, undefined, true);
  if (field === "effect")
    return options.effects.includes(value)
      ? updateFlowValue(row, path, value)
      : row;
  if (!/^#[0-9a-f]{6}$/i.test(value)) return row;
  const channels = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16));
  return updateFlowValue(row, path, channels);
}
