import { describe, expect, it } from "vitest";
import type { Control } from "../types";
import {
  buttonActions,
  buttonCommand,
  buttonLabel,
  needsConfirmation,
} from "./buttonCardModel";
import { usable } from "./homeModel";

const device = (domain: string, state: string, actions: string[]) =>
  ({
    domain,
    state,
    availability: "available",
    capabilities: [{ kind: domain, actions }],
  }) as Control;

describe("dashboard buttons", () => {
  it("resolves toggles from live state without guessing when state is ambiguous", () => {
    const lamp = device("light", "off", [
      "turn_on",
      "turn_off",
      "set_brightness",
    ]);
    expect(buttonActions(lamp)).toEqual(["toggle", "turn_on", "turn_off"]);
    expect(buttonCommand(lamp, "toggle")).toBe("turn_on");
    expect(buttonCommand({ ...lamp, state: "on" }, "toggle")).toBe("turn_off");
    expect(
      buttonCommand({ ...lamp, state: "unknown" }, "toggle"),
    ).toBeUndefined();
    expect(buttonCommand(lamp, "turn_off")).toBe("turn_off");
  });
  it("only allows actions still supported by the selected device and current user", () => {
    const restricted = device("switch", "off", ["turn_on"]);
    expect(buttonActions(restricted)).toEqual(["turn_on"]);
    expect(buttonCommand(restricted, "turn_off")).toBeUndefined();
    expect(buttonCommand(restricted, "toggle")).toBeUndefined();
    expect(buttonCommand(undefined, "press")).toBeUndefined();
    expect(buttonActions(device("sensor", "off", ["turn_on"]))).toEqual([]);
    expect(buttonActions(device("scene", "unknown", []))).toEqual([]);
    expect(
      buttonActions(
        device("media_player", "idle", ["media_pause", "set_volume"]),
      ),
    ).toEqual(["media_pause"]);
  });
  it.each(["button", "input_button"])(
    "accepts a first press of %s but guards against accidental taps",
    (domain) => {
      const c = device(domain, "unknown", ["press"]);
      expect(usable(c)).toBe(true);
      expect(usable({ ...c, availability: "unavailable" })).toBe(false);
      expect(buttonCommand(c, "press")).toBe("press");
      expect(needsConfirmation("press")).toBe(true);
      expect(buttonLabel("press", "nb")).toBe("Trykk");
      expect(buttonLabel("press", "en")).toBe("Press");
    },
  );
  it("retains the existing safeguards for scenes, locks and covers", () => {
    for (const action of [
      "activate",
      "lock",
      "unlock",
      "open_cover",
      "close_cover",
    ])
      expect(needsConfirmation(action)).toBe(true);
    expect(needsConfirmation("stop_cover")).toBe(false);
    expect(needsConfirmation("turn_off")).toBe(false);
  });
});
