import hashlib
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field


class Capability(BaseModel):
    kind: str
    actions: list[str] = []
    unit: str | None = None
    minimum: float | None = None
    maximum: float | None = None
    step: float | None = None


class Control(BaseModel):
    id: str
    entity_id: str
    device_id: str | None = None
    area_id: str | None = None
    name: str
    domain: str
    state: str
    attributes: dict[str, Any]
    capabilities: list[Capability]
    availability: Literal["available", "unavailable", "unknown"]
    updated_at: str | None
    integration: str | None = None
    connectivity: str = "unknown"
    diagnostic: bool = False


class Command(BaseModel):
    model_config = {"extra": "forbid"}
    action: Literal[
        "start",
        "pause",
        "stop",
        "return_to_base",
        "locate",
        "clean_spot",
        "set_fan_speed",
        "clean_area",
        "turn_on",
        "turn_off",
        "set_temperature",
        "set_hvac_mode",
        "set_brightness",
        "activate",
        "press",
        "lock",
        "unlock",
        "open_cover",
        "close_cover",
        "stop_cover",
        "media_play",
        "media_pause",
        "media_stop",
        "media_next_track",
        "media_previous_track",
        "set_volume",
        "set_mute",
        "set_rgb_color",
        "set_color_temp",
    ]
    value: Annotated[float, Field(allow_inf_nan=False)] | tuple[int, int, int] | None = None
    hvac_mode: str | None = Field(default=None, max_length=40)
    fan_speed: str | None = Field(default=None, max_length=100)
    area_ids: list[str] = Field(default_factory=list, max_length=100)
    confirmed: bool = False


def normalize(states, entities, devices, temperature_unit=None):
    result = []
    for entity_id, state in states.items():
        registry = entities.get(entity_id, {})
        if registry.get("disabled_by"):
            continue
        domain = entity_id.split(".")[0]  # HA domain selects schema, never physical identity.
        if domain not in {
            "light",
            "switch",
            "climate",
            "sensor",
            "binary_sensor",
            "button",
            "input_button",
            "automation",
            "lock",
            "cover",
            "camera",
            "weather",
            "alarm_control_panel",
            "scene",
            "script",
            "person",
            "media_player",
            "vacuum",
        }:
            continue
        a = state.get("attributes", {})
        if domain == "climate" and temperature_unit:
            a = {"temperature_unit": temperature_unit, **a}
        caps = []
        if domain in {"light", "switch", "automation"}:
            caps.append(Capability(kind="power", actions=["turn_on", "turn_off"]))
        if domain == "light" and set(a.get("supported_color_modes", [])) - {"onoff", "unknown"}:
            caps.append(
                Capability(
                    kind="brightness", actions=["set_brightness"], minimum=0, maximum=100, step=1, unit="%"
                )
            )
        if domain == "light":
            modes = set(a.get("supported_color_modes", []))
            if modes & {"hs", "xy", "rgb", "rgbw", "rgbww"}:
                caps.append(Capability(kind="color", actions=["set_rgb_color"]))
            low, high = a.get("min_color_temp_kelvin"), a.get("max_color_temp_kelvin")
            if (
                "color_temp" in modes
                and isinstance(low, (int, float))
                and isinstance(high, (int, float))
                and 1000 <= low <= high <= 40000
            ):
                caps.append(
                    Capability(
                        kind="color_temperature",
                        actions=["set_color_temp"],
                        minimum=low,
                        maximum=high,
                        step=1,
                        unit="K",
                    )
                )
        # Match HA controls: explicit device step wins; otherwise 0.5 °C / 1 °F.
        temperature_step = a.get("target_temp_step") or (1 if a.get("temperature_unit") == "°F" else 0.5)
        if (
            domain == "climate"
            and a.get("supported_features", 0) & 1
            and all(isinstance(a.get(k), (int, float)) for k in ("min_temp", "max_temp"))
            and a["min_temp"] <= a["max_temp"]
            and isinstance(temperature_step, (int, float))
            and temperature_step > 0
        ):
            caps.append(
                Capability(
                    kind="temperature",
                    actions=["set_temperature"],
                    minimum=a["min_temp"],
                    maximum=a["max_temp"],
                    step=temperature_step,
                    unit=a.get("temperature_unit"),
                )
            )
        if (
            domain == "climate"
            and isinstance(a.get("hvac_modes"), list)
            and any(
                mode in {"off", "heat", "cool", "heat_cool", "auto", "dry", "fan_only"}
                for mode in a["hvac_modes"]
                if isinstance(mode, str)
            )
        ):
            caps.append(Capability(kind="hvac_mode", actions=["set_hvac_mode"]))
        if domain in {"sensor", "binary_sensor", "lock"}:
            caps.append(Capability(kind=a.get("device_class", domain), unit=a.get("unit_of_measurement")))
        if domain in {"scene", "script"}:
            caps.append(Capability(kind="scene", actions=["activate"]))
        if domain in {"button", "input_button"}:
            caps.append(Capability(kind="button", actions=["press"]))
        if domain == "lock":
            caps.append(Capability(kind="lock", actions=["lock", "unlock"]))
        if domain == "cover":
            features = a.get("supported_features", 0)
            caps.append(
                Capability(
                    kind="cover",
                    actions=[
                        action
                        for bit, action in [(1, "open_cover"), (2, "close_cover"), (8, "stop_cover")]
                        if features & bit
                    ],
                )
            )
        if domain == "vacuum":
            features = a.get("supported_features", 0)
            features = features if isinstance(features, int) else 0
            actions = [
                action
                for bit, action in [
                    (1, "turn_on"),
                    (2, "turn_off"),
                    (4, "pause"),
                    (8, "stop"),
                    (16, "return_to_base"),
                    (512, "locate"),
                    (1024, "clean_spot"),
                    (8192, "start"),
                ]
                if features & bit
            ]
            speeds = a.get("fan_speed_list")
            if features & 32 and isinstance(speeds, list) and any(isinstance(v, str) for v in speeds):
                actions.append("set_fan_speed")
            options = registry.get("options")
            options = options.get("vacuum") if isinstance(options, dict) else None
            mapping = options.get("area_mapping", {}) if isinstance(options, dict) else {}
            mapped = (
                [
                    key
                    for key, segments in mapping.items()
                    if isinstance(key, str) and isinstance(segments, list) and segments
                ]
                if isinstance(mapping, dict)
                else []
            )
            a = {**a, "smarti_cleaning_areas": mapped}
            if features & 16384 and mapped:
                actions.append("clean_area")
            caps.append(Capability(kind="vacuum", actions=actions))
        if domain == "media_player":
            features = a.get("supported_features", 0)
            features = features if isinstance(features, int) else 0
            actions = [
                action
                for bit, action in [
                    (1, "media_pause"),
                    (16, "media_previous_track"),
                    (32, "media_next_track"),
                    (128, "turn_on"),
                    (256, "turn_off"),
                    (4096, "media_stop"),
                    (16384, "media_play"),
                ]
                if features & bit
            ]
            caps.append(Capability(kind="media", actions=actions))
            if features & 4:
                caps.append(
                    Capability(
                        kind="volume", actions=["set_volume"], minimum=0, maximum=100, step=1, unit="%"
                    )
                )
            if features & 8:
                caps.append(Capability(kind="mute", actions=["set_mute"], minimum=0, maximum=1, step=1))
        device_id = registry.get("device_id")
        device = devices.get(device_id, {})
        raw = state.get("state", "unknown")
        result.append(
            Control(
                id=registry.get("id") or entity_id,
                entity_id=entity_id,
                device_id=device_id,
                area_id=registry.get("area_id") or device.get("area_id"),
                name=registry.get("name") or a.get("friendly_name") or entity_id,
                domain=domain,
                state=raw,
                # Presence needs only the name and state, never location/user/tracker metadata.
                attributes={}
                if domain == "person"
                else {
                    **{k: v for k, v in a.items() if k not in {"access_token", "entity_picture"}},
                    **(
                        {
                            f"smarti_device_{key}": device[key]
                            for key in ("manufacturer", "model")
                            if isinstance(device.get(key), str) and device[key]
                        }
                        if domain == "media_player"
                        else {}
                    ),
                    **(
                        {
                            "smarti_artwork": hashlib.sha256(
                                str(
                                    (a.get("entity_picture"), a.get("media_content_id"), a.get("media_title"))
                                ).encode()
                            ).hexdigest()[:20]
                        }
                        if domain == "media_player" and a.get("entity_picture")
                        else {}
                    ),
                },
                capabilities=caps,
                # A button or scene with no previous activation has no timestamp yet.
                availability="available"
                if raw == "unknown" and domain in {"scene", "button", "input_button"}
                else raw
                if raw in {"unknown", "unavailable"}
                else "available",
                updated_at=state.get("last_updated"),
                integration=registry.get("platform"),
                diagnostic=registry.get("entity_category") in {"diagnostic", "config"},
            )
        )
    return result
