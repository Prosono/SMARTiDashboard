import { describe, expect, it } from "vitest";
import { controlState, currentControlState } from "./controlState";
const sensor = (device_class: string) => ({
  domain: "binary_sensor",
  attributes: { device_class },
});
describe("semantic device status", () => {
  it.each(["door", "window", "opening", "garage_door"])(
    "keeps HA normalized %s contact polarity",
    (kind) => {
      expect(controlState(sensor(kind), "on", "nb")).toBe("Åpen");
      expect(controlState(sensor(kind), "off", "nb")).toBe("Lukket");
      expect(controlState(sensor(kind), "on", "en")).toBe("Open");
      expect(controlState(sensor(kind), "off", "en")).toBe("Closed");
    },
  );
  it.each([
    ["battery", "Low battery", "Normal battery"],
    ["lock", "Unlocked", "Locked"],
    ["safety", "Unsafe", "Safe"],
    ["moisture", "Wet", "Dry"],
    ["motion", "Motion detected", "No motion"],
    ["smoke", "Smoke detected", "Clear"],
    ["connectivity", "Connected", "Disconnected"],
  ])("uses %s meaning", (kind, on, off) => {
    expect(controlState(sensor(kind), "on", "en")).toBe(on);
    expect(controlState(sensor(kind), "off", "en")).toBe(off);
  });
  it("does not interpret unknown data as safe or closed", () => {
    expect(controlState(sensor("door"), "unknown", "nb")).toBe("Ukjent");
    expect(controlState(sensor("door"), "unavailable", "nb")).toBe(
      "Utilgjengelig",
    );
    expect(controlState(sensor("smoke"), "unexpected", "nb")).toBe(
      "unexpected",
    );
  });
  it.each([
    ["motion", "Bevegelse", "Ingen bevegelse", "Motion detected", "No motion"],
    [
      "occupancy",
      "Tilstedeværelse",
      "Ingen tilstedeværelse",
      "Presence detected",
      "No presence",
    ],
    [
      "presence",
      "Tilstedeværelse",
      "Ingen tilstedeværelse",
      "Presence detected",
      "No presence",
    ],
    [
      "tamper",
      "Manipulering",
      "Ingen manipulering",
      "Tampering detected",
      "No tampering",
    ],
  ])(
    "distinguishes active, idle and missing %s readings",
    (kind, active, idle, activeEn, idleEn) => {
      const c = sensor(kind);
      expect(controlState(c, "on", "nb")).toBe(active);
      expect(controlState(c, "off", "nb")).toBe(idle);
      expect(controlState(c, "on", "en")).toBe(activeEn);
      expect(controlState(c, "off", "en")).toBe(idleEn);
      expect(
        currentControlState(
          { ...c, state: "off", availability: "unknown" },
          "nb",
        ),
      ).toBe("Ukjent");
      expect(
        currentControlState(
          { ...c, state: "on", availability: "unavailable" },
          "en",
        ),
      ).toBe("Unavailable");
    },
  );
  it("uses the selected presentation without concealing an active alarm in history", () => {
    const c = {
      domain: "binary_sensor",
      state: "off",
      attributes: { device_class: "tamper", smarti_display_as: "presence" },
    };
    expect(controlState(c, "off", "nb")).toBe("Ingen tilstedeværelse");
    expect(controlState(c, "on", "nb")).toBe("Manipulering");
    expect(controlState(c, "unknown", "en")).toBe("Unknown");
    expect(c.attributes.device_class).toBe("tamper");
  });
  it("preserves switch semantics and numeric measurements", () => {
    expect(
      controlState(
        { domain: "switch", attributes: { device_class: "door" } },
        "on",
        "nb",
      ),
    ).toBe("På");
    expect(controlState(undefined, "21.5", "nb")).toBe("21.5");
    expect(controlState(sensor("future_class"), "off", "en")).toBe("Off");
  });
});
