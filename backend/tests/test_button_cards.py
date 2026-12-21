"""Dashboard buttons only issue explicit, supported actions through the normal command API."""

import asyncio
from unittest.mock import AsyncMock

import pytest
from app.ha import HomeAssistant
from test_api import login
from test_home_layout import card
from test_management import client  # noqa: F401


def add_button(hub, entity, state="unknown"):
    hub.app.state.ha.states[entity] = {
        "entity_id": entity,
        "state": state,
        "attributes": {"friendly_name": "Ring"},
    }


def button(entity, action):
    return card("custom:shortcut", config={"type": "button", "sources": [entity], "button_action": action})


@pytest.mark.parametrize("suffix", ["", "?surface=mobile"])
@pytest.mark.parametrize(
    "entity, action",
    [
        ("button.ring", "press"),
        ("input_button.ring", "press"),
        ("light.kitchen", "turn_off"),
        ("switch.kitchen", "toggle"),
    ],
)
def test_saving_button_does_not_run_it(client, suffix, entity, action):  # noqa: F811
    if action == "press":
        add_button(client, entity)
    path = "/api/home/layout/overview" + suffix
    item = button(entity, action)
    initial = client.app.state.ha.states[entity]["state"]
    saved = client.put(path, json={"revision": 0, "items": [item]})
    assert saved.status_code == 200
    restored = client.get(path).json()
    assert restored == saved.json()
    config = restored["items"][0]["config"]
    assert config["type"] == "button"
    assert config["sources"] == [entity]
    assert config["button_action"] == action
    assert client.app.state.ha.states[entity]["state"] == initial


@pytest.mark.parametrize(
    "config",
    [
        {"type": "button", "sources": ["light.kitchen"]},
        {"type": "button", "button_action": "press", "sources": []},
        {"type": "button", "button_action": "press", "sources": ["button.a", "button.b"]},
        {"type": "button", "button_action": "press", "sources": ["sensor.test"]},
        {"type": "button", "button_action": "press", "sources": ["light.kitchen"]},
        {"type": "button", "button_action": "turn_on", "sources": ["button.test"]},
        {"type": "button", "button_action": "restart", "sources": ["switch.kitchen"]},
        {"type": "auto", "button_action": "press", "sources": ["button.test"]},
    ],
)
def test_button_action_must_match_one_source(client, config):  # noqa: F811
    path = "/api/home/layout/overview"
    assert (
        client.put(path, json={"revision": 0, "items": [card("custom:bad", config=config)]}).status_code
        == 422
    )
    assert client.get(path).json()["revision"] == 0


@pytest.mark.parametrize("domain", ["button", "input_button"])
def test_button_press_requires_confirmation_and_works_before_first_timestamp(client, domain):  # noqa: F811
    entity = domain + ".ring"
    add_button(client, entity)
    control = next(c for c in client.get("/api/home").json()["controls"] if c["entity_id"] == entity)
    assert control["availability"] == "available"
    assert control["capabilities"][0]["actions"] == ["press"]
    path = f"/api/controls/{entity}/commands"
    assert client.post(path, json={"action": "turn_on"}).status_code == 422
    assert client.post(path, json={"action": "press"}).status_code == 422
    assert client.app.state.ha.states[entity]["state"] == "unknown"
    assert client.post(path, json={"action": "press", "confirmed": True}).json()["status"] == "simulated"
    assert client.app.state.ha.states[entity]["state"] != "unknown"
    add_button(client, entity, "unavailable")
    assert client.post(path, json={"action": "press", "confirmed": True}).status_code == 409


@pytest.mark.parametrize("domain", ["button", "input_button"])
def test_real_press_targets_matching_ha_domain(domain):
    ha = HomeAssistant("", "")
    ha.connected = True
    entity = domain + ".ring"
    ha.request = AsyncMock(return_value={"context": {"id": "one"}})
    ha.states[entity] = {"context": {"id": "one"}}
    result = asyncio.run(ha.command(entity, "press"))
    assert result["status"] == "state_updated"
    ha.request.assert_awaited_once_with(
        "call_service", domain=domain, service="press", target={"entity_id": entity}, service_data={}
    )


@pytest.mark.parametrize("maintenance", [False, True])
def test_restricted_users_cannot_bypass_permissions_via_button(client, maintenance):  # noqa: F811
    entity = "button.maintenance" if maintenance else "input_button.ring"
    add_button(client, entity)
    if maintenance:
        client.app.state.ha.entities[entity] = {"entity_category": "config"}
    client.post(
        "/api/users", json={"name": "restricted", "password": "restricted-not-for-live", "role": "user"}
    )
    account = next(a for a in client.get("/api/manage/accounts").json() if a["name"] == "restricted")
    if not maintenance:
        client.put(
            f"/api/manage/accounts/{account['id']}/access",
            json={"profile": "custom", "permissions": ["other.view", "other.control"]},
        )
    client.post("/api/logout")
    login(client, "restricted", "restricted-not-for-live")
    control = next(c for c in client.get("/api/home").json()["controls"] if c["entity_id"] == entity)
    assert not any(cap["actions"] for cap in control["capabilities"])
    assert (
        client.post(
            f"/api/controls/{entity}/commands", json={"action": "press", "confirmed": True}
        ).status_code
        == 403
    )
    assert client.app.state.ha.states[entity]["state"] == "unknown"
