import type { Control } from "../types";
import { hasAirConditionerHint, householdApplianceArt } from "./equipmentModel";
import { displayKind } from "./displayAs";
import { numeric } from "./homeModel";

export function monetarySensor(c: Control) {
  return (
    c.attributes.device_class === "monetary" ||
    /^(NOK|SEK|DKK|EUR|USD|GBP|kr|øre|öre|€|\$|£)(\/kWh)?$/i.test(
      String(c.attributes.unit_of_measurement || "").trim(),
    )
  );
}

/** Illustrative categories for measured and computed entities; never a claimed product model. */
export function sensorArtworkKind(c: Control): string | null {
  if (c.domain !== "sensor") return null;
  const selected = displayKind(c);
  if (selected) return selected;
  const dc = String(c.attributes.device_class || "");
  const unit = String(c.attributes.unit_of_measurement || "").trim();
  const hints = [
    c.entity_id,
    c.name,
    c.device_name,
    c.integration,
    c.attributes.icon,
  ]
    .filter((v) => typeof v === "string")
    .join(" ")
    .toLowerCase()
    .replace(/[_-]/g, " ");
  if (dc === "battery") return "battery";
  if (monetarySensor(c)) return "money";
  if (["power", "energy"].includes(dc) || /^(k?W|k?Wh|MW|MWh)$/.test(unit))
    return "meter";
  if (/\bbackup\b|sikkerhetskop|database backup|backup restore/.test(hints))
    return "backup";
  if (
    dc === "humidity" ||
    (!dc && unit === "%" && /humidity|luftfukt|fuktighet/.test(hints))
  )
    return "humidity-sensor";
  if (hasAirConditionerHint(c)) return "air-conditioner";
  if (
    /people|person count|personer|occupancy|people inside|account group/.test(
      hints,
    )
  )
    return "presence";
  if (dc === "timestamp" || dc === "date") return "calendar";
  if (dc === "temperature" || ["°C", "°F"].includes(unit))
    return "temperature-sensor";
  if (
    ["pressure", "carbon_dioxide", "volatile_organic_compounds"].includes(dc) ||
    ["hPa", "ppm"].includes(unit)
  )
    return "environment";
  return householdApplianceArt(c) ?? "data";
}

export function sensorPortrait(c: Control, available: boolean): string | null {
  const kind = sensorArtworkKind(c);
  if (kind !== "presence") return kind;
  const count = available ? numeric(c) : null;
  if (count === null || count < 0) return "data";
  return count > 0 ? "presence" : "presence-idle";
}

export function sensorDeviceArtwork(
  c: Control,
  available = true,
): string | null {
  const kind = sensorPortrait(c, available);
  return kind
    ? new URL(`home/equipment/${kind}.webp`, document.baseURI).href
    : null;
}
