import { describe, expect, it } from "vitest";
import type { Control } from "../types";
import {
  flowLightOptions,
  rgbToHex,
  updateFlowLightOption,
} from "./flowLightColorModel";

const light = (id: string, effects: unknown[], rgb = true): Control => ({
  id,
  name: id,
  device_id: null,
  area_id: null,
  updated_at: null,
  integration: null,
  diagnostic: false,
  state: "off",
  availability: "available",
  entity_id: "light." + id,
  domain: "light",
  capabilities: rgb
    ? [
        {
          kind: "color",
          actions: ["set_rgb_color"],
          minimum: null,
          maximum: null,
          step: null,
          unit: null,
        },
      ]
    : [],
  attributes: { effect_list: effects },
});
const home = {
  controls: [
    light("a", ["Fire", "Wave", "Fire", null, "", "{{ template }}"]),
    light("b", ["Wave", "Holiday"]),
    light("dim", [], false),
    light("plain", []),
  ],
};
const step = { action: "light.turn_on", target: { entity_id: "light.a" } };

describe("Flow light controls", () => {
  it("exposes only effects advertised on every target and never modifies other properties", () => {
    const row = {
      ...step,
      target: { entity_id: ["light.a", "b"] },
      data: { brightness_pct: "{{ level }}", transition: 2 },
    };
    const opts = flowLightOptions(row, home)!;
    expect(opts.effects).toEqual(["Wave"]);
    expect(flowLightOptions(step, home)?.effects).toEqual(["Fire", "Wave"]);
    expect(updateFlowLightOption(row, opts, "effect", "Fire")).toBe(row);
    const changed = updateFlowLightOption(row, opts, "effect", "Wave");
    expect(changed).toEqual({ ...row, data: { ...row.data, effect: "Wave" } });
    expect(row.data).not.toHaveProperty("effect");
    expect(updateFlowLightOption(changed, opts, "effect", "")).toEqual(row);
  });

  it("preserves legacy service data and removes only the RGB field on clear", () => {
    const row = {
      service: "light.turn_on",
      data_template: {
        entity_id: "light.a",
        brightness: "{{ level }}",
        effect: "Wave",
      },
    };
    const opts = flowLightOptions(row, home)!;
    expect(opts.hex).toBeNull();
    const next = updateFlowLightOption(row, opts, "rgb_color", "#0BfF00");
    expect(next).toEqual({
      ...row,
      data_template: { ...row.data_template, rgb_color: [11, 255, 0] },
    });
    expect(flowLightOptions(next, home)?.hex).toBe("#0bff00");
    expect(updateFlowLightOption(next, opts, "rgb_color", "")).toEqual(row);
    expect(updateFlowLightOption(row, opts, "rgb_color", "#F09")).toBe(row);
  });

  it("allows an incompatible setting to be removed after a target change", () => {
    const row = {
      ...step,
      target: { entity_id: ["light.a", "light.dim"] },
      data: { rgb_color: [0, 24, 200], effect: "Pulse", brightness: 198 },
    };
    const opts = flowLightOptions(row, home)!;
    expect(opts.unsupported).toEqual(["rgb_color", "effect"]);
    expect(updateFlowLightOption(row, opts, "effect", "Pulse")).toBe(row);
    expect(updateFlowLightOption(row, opts, "rgb_color", "").data).toEqual({
      effect: "Pulse",
      brightness: 198,
    });
    expect(updateFlowLightOption(row, opts, "effect", "").data).toEqual({
      rgb_color: [0, 24, 200],
      brightness: 198,
    });
  });
  it("keeps unknown colors and color temperatures intact", () => {
    for (const data of [
      { rgb_color: "{{ color }}" },
      { rgb_color: [1, 0, "{{ blue }}"] },
      { hs_color: [120, 80] },
      { color_temp: 300 },
      { color_temp_kelvin: 2700 },
      { rgbww_color: [1, 2, 3, 4, 5] },
      { white: 200 },
      { color_name: "red" },
      { xy_color: [1, 1] },
      { profile: "reading" },
    ]) {
      const row = { ...step, data };
      const opts = flowLightOptions(row, home)!;
      expect(opts.color).toBe(false);
      expect(updateFlowLightOption(row, opts, "rgb_color", "#aabbcc")).toBe(
        row,
      );
    }
    for (const effect of ["{{ dynamic }}", "discontinued"]) {
      expect(
        flowLightOptions({ ...step, data: { effect } }, home)?.effects,
      ).toEqual([]);
    }
    for (const v of [
      null,
      [0, 1],
      [1, 2, 3, 4],
      [1, 2, 300],
      [1, 2, -1],
      [1, 2, 1.5],
      ["1", 0, 0],
    ])
      expect(rgbToHex(v)).toBeNull();
  });

  it("does not infer support from a partial set of targets or expose unadvertised effects", () => {
    for (const target of [
      { entity_id: ["light.a", "light.dim"] },
      { entity_id: ["light.a", "light.missing"] },
      { entity_id: "{{ lights }}" },
      { entity_id: "light.a", area_id: "kitchen" },
      { entity_id: [] },
    ])
      expect(flowLightOptions({ ...step, target }, home)).toBeNull();
    for (const change of [
      { action: "light.turn_off" },
      { data: "{{ data }}" },
      { data_template: "{{ data }}" },
      { data: {}, data_template: {} },
      { data: { entity_id: "light.b" } },
    ])
      expect(flowLightOptions({ ...step, ...change }, home)).toBeNull();
    expect(
      flowLightOptions({ ...step, target: { entity_id: "light.plain" } }, home)
        ?.effects,
    ).toEqual([]);
  });
});
