import { expect, it } from "vitest";
import {
  deviceWorkspaceNetworkProviders,
  deviceWorkspaceStatus,
} from "./deviceWorkspaceModel";
import type { Control } from "./types";

it("keeps the alert tone tied to the reported class when changing sensor presentation", () => {
  const control: Control = {
    id: "tamper",
    entity_id: "binary_sensor.tamper",
    name: "Sensor",
    domain: "binary_sensor",
    attributes: { device_class: "tamper", smarti_display_as: "movement" },
    availability: "available",
    state: "on",
    area_id: null,
    device_id: null,
    capabilities: [],
    integration: null,
    diagnostic: false,
    updated_at: null,
  };
  expect(deviceWorkspaceStatus(control, "nb", false)).toEqual({
    label: "Manipulering",
    tone: "warning",
  });
  const assigned = {
    ...control,
    attributes: { device_class: "door", smarti_display_as: "tamper" },
  };
  expect(deviceWorkspaceStatus(assigned, "nb", false)).toEqual({
    label: "Manipulering",
    tone: "warning",
  });
  expect(
    deviceWorkspaceStatus({ ...control, state: "off" }, "nb", false),
  ).toEqual({
    label: "Ingen bevegelse",
    tone: "positive",
  });
  expect(
    deviceWorkspaceStatus({ ...control, availability: "unknown" }, "en", false),
  ).toEqual({
    label: "Unknown",
    tone: "neutral",
  });
});

it("classifies network controls from their integration and physical device", () => {
  const controls = [
    { id: "relay", device_id: "shelly-1pm", integration: "shelly" },
    {
      id: "aliased-light",
      device_id: "shelly-1pm",
      integration: "switch_as_x",
    },
    { id: "temperature", device_id: "esp-probe", integration: "esphome" },
    { id: "plug", device_id: "tapo-plug", integration: "tplink" },
    { id: "led-strip", device_id: null, integration: "wled" },
    { id: "unknown-mqtt", device_id: "zigbee-plug", integration: "mqtt" },
    { id: "matter-light", device_id: "matter-light", integration: "matter" },
    { id: "unlinked", device_id: null, integration: "switch_as_x" },
  ];

  expect(deviceWorkspaceNetworkProviders(controls)).toEqual(
    new Map([
      ["relay", "Shelly"],
      ["aliased-light", "Shelly"],
      ["temperature", "ESPHome"],
      ["plug", "TP-Link Smart Home"],
      ["led-strip", "WLED"],
    ]),
  );
});
