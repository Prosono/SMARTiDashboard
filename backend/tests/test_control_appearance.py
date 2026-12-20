"""Per-control presentation overrides are shared, without changing HA controls."""

import pytest
from test_api import login
from test_management import client  # noqa: F401


def find_control(browser, entity):
    return next(c for c in browser.get("/api/home").json()["controls"] if c["entity_id"] == entity)


@pytest.mark.parametrize(
    ("entity", "choice"),
    [
        ("binary_sensor.front_door", "movement"),
        ("binary_sensor.front_door", "presence"),
        ("binary_sensor.front_door", "tamper"),
        ("binary_sensor.front_door", "motion"),
        ("sensor.bedroom_temperature", "temperature-sensor"),
        ("sensor.bedroom_temperature", "humidity-sensor"),
        ("light.living_pendant", "spot"),
        ("climate.living", "panel-heater"),
        ("switch.kitchen", "dishwasher"),
        ("switch.kitchen", "bulb"),
        ("cover.kitchen", "awning"),
    ],
)
def test_display_as_round_trip_changes_only_presentation(client, entity, choice):  # noqa: F811
    ha = client.app.state.ha
    if entity == "cover.kitchen":
        ha.states[entity] = {"entity_id": entity, "attributes": {"device_class": "blind"}, "state": "open"}
    route = f"/api/controls/{entity}/appearance"
    original = find_control(client, entity)
    assert original["attributes"]["smarti_display_as"] == "auto"
    revision = ha.revision
    assert client.patch(route, json={"display_as": choice}).is_success
    assert ha.revision > revision
    assert find_control(client, entity) == original | {
        "attributes": original["attributes"] | {"smarti_display_as": choice}
    }
    assert "smarti_display_as" not in ha.states[entity]["attributes"]
    assert client.patch(route, json={"display_as": "auto"}).is_success
    assert find_control(client, entity) == original


def test_media_display_and_existing_player_editor_share_the_same_choice(client):  # noqa: F811
    entity = "media_player.speaker"
    client.app.state.ha.states[entity] = {
        "entity_id": entity,
        "state": "idle",
        "attributes": {"device_class": "speaker"},
    }
    route = f"/api/controls/{entity}/appearance"
    assert client.put(route, json={"name": "Speaker", "icon": "speaker", "image": "mini"}).is_success
    assert find_control(client, entity)["attributes"]["smarti_display_as"] == "mini"
    assert client.patch(route, json={"display_as": "soundbar"}).is_success
    player = find_control(client, entity)
    assert player["name"] == "Speaker"
    assert player["attributes"]["smarti_icon"] == "speaker"
    assert player["attributes"]["smarti_media_image"] == "soundbar"
    assert client.patch(route, json={"display_as": "presence"}).status_code == 422
    assert client.patch(route, json={"display_as": "auto"}).is_success
    assert find_control(client, entity)["attributes"]["smarti_media_image"] == "auto"


def test_display_is_independent_of_legacy_name_icon_and_other_controls(client):  # noqa: F811
    route = "/api/controls/light.kitchen/appearance"
    assert client.put(route, json={"name": "Bench", "icon": "strip"}).is_success
    assert client.patch(route, json={"display_as": "spot"}).is_success
    control = find_control(client, "light.kitchen")
    assert control["name"] == "Bench"
    assert control["attributes"]["smarti_icon"] == "strip"
    assert find_control(client, "switch.kitchen")["attributes"]["smarti_display_as"] == "auto"
    assert client.patch(route, json={"name": " Bench 2 "}).is_success
    assert find_control(client, "light.kitchen")["attributes"]["smarti_display_as"] == "spot"
    assert client.put(route, json={"name": "Worktop", "icon": "bulb"}).is_success
    assert find_control(client, "light.kitchen")["attributes"]["smarti_display_as"] == "spot"
    assert client.patch(route, json={"display_as": "auto"}).is_success
    restored = find_control(client, "light.kitchen")
    assert restored["name"] == "Worktop"
    assert restored["attributes"]["smarti_icon"] == "bulb"


def test_display_uses_registry_id_and_is_visible_to_residents_but_admin_only_to_edit(client):  # noqa: F811
    ha = client.app.state.ha
    entity, renamed = "binary_sensor.front_door", "binary_sensor.entry"
    route = f"/api/controls/{entity}/appearance"
    body = {"display_as": "window"}
    assert client.patch(route, json=body, headers={"x-csrf-token": "wrong"}).status_code == 403
    assert client.patch(route, json=body).is_success
    ha.entities[renamed] = ha.entities.pop(entity) | {"entity_id": renamed}
    ha.states[renamed] = ha.states.pop(entity) | {"entity_id": renamed}
    client.post("/api/users", json={"name": "resident", "password": "another-strong-password"})
    client.post("/api/logout")
    login(client, "resident", "another-strong-password")
    assert find_control(client, renamed)["attributes"]["smarti_display_as"] == "window"
    assert client.patch(f"/api/controls/{renamed}/appearance", json={"display_as": "auto"}).status_code == 403


def test_invalid_display_does_not_overwrite_existing_preferences(client):  # noqa: F811
    route = "/api/controls/binary_sensor.front_door/appearance"
    assert client.patch(route, json={"display_as": "presence", "name": "Entrance"}).is_success
    for invalid in ["humidity-sensor", "presence-idle", "tamper-idle", "../../secret", "", None]:
        assert client.patch(route, json={"display_as": invalid, "name": "Wrong"}).status_code == 422
    assert client.patch(route, json={"display_as": "tamper", "state": "off"}).status_code == 422
    assert (
        client.patch("/api/controls/automation.evening/appearance", json={"display_as": "plug"}).status_code
        == 422
    )
    assert (
        client.patch("/api/controls/sensor.unknown/appearance", json={"display_as": "data"}).status_code
        == 404
    )
    control = find_control(client, "binary_sensor.front_door")
    assert control["name"] == "Entrance"
    assert control["attributes"]["smarti_display_as"] == "presence"
