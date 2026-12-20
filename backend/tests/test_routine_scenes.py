from unittest.mock import AsyncMock, call

import pytest
from app.ha import HAError
from test_management import client as home_client  # noqa: F401

MODE = "/api/home/modes/night"
RUN = MODE + "/run"


@pytest.fixture
def client(home_client):  # noqa: F811
    ha = home_client.app.state.ha
    for eid in ["scene.soft", "scene.dark"]:
        # Native scenes can have no configuration ID and no activation history.
        ha.states[eid] = {"state": "unknown", "attributes": {"friendly_name": "Night"}}
        ha.entities[eid] = {"id": f"reg-{eid}", "entity_id": eid}
    ha.request = AsyncMock()
    return home_client


def test_multiple_native_scenes_are_bound_without_activation_and_run_only_as_confirmed(client, monkeypatch):
    ha = client.app.state.ha
    monkeypatch.setattr(client.app.state.auth.settings, "mode", "live")
    assert client.put(MODE, json={"control_id": "scene.soft", "scene_ids": ["reg-scene.dark"]}).is_success
    prefs = client.get("/api/home/preferences").json()
    ids = [prefs["modes"]["night"], *prefs["mode_scenes"]["night"]]
    assert ids == ["reg-scene.soft", "reg-scene.dark"]
    assert client.post(RUN, json={"confirmed": True}).status_code == 409
    assert client.post(RUN, json={"confirmed": True, "target_ids": ids[::-1]}).status_code == 409
    ha.request.assert_not_awaited()
    body = {"confirmed": True, "target_ids": ids}
    assert client.post(RUN, json=body).json()["status"] == "accepted_unconfirmed"
    assert ha.request.await_args_list == [
        call("call_service", domain="scene", service="turn_on", target={"entity_id": eid}, service_data={})
        for eid in ("scene.soft", "scene.dark")
    ]
    assert client.put(MODE, json={"control_id": None}).is_success
    assert client.get("/api/home/preferences").json()["mode_scenes"] == {}
    assert client.post(RUN, json=body).status_code == 409


def test_mixed_routine_preflights_every_action_and_stops_on_uncertain_result(client, monkeypatch):
    ha = client.app.state.ha
    monkeypatch.setattr(client.app.state.auth.settings, "mode", "live")
    ids = ["demo-automation.evening", "reg-scene.soft", "reg-scene.dark"]
    assert client.put(MODE, json={"control_id": ids[0], "scene_ids": ids[1:]}).is_success
    body = {"confirmed": True, "target_ids": ids}
    ha.states["scene.dark"]["state"] = "unavailable"
    assert client.post(RUN, json=body).status_code == 409
    ha.request.assert_not_awaited()
    ha.states["scene.dark"]["state"] = "unknown"
    ha.request.side_effect = [None, HAError("offline")]
    assert client.post(RUN, json=body).status_code == 504
    assert ha.request.await_count == 2
    assert ha.request.await_args_list[0] == call(
        "call_service",
        domain="automation",
        service="trigger",
        target={"entity_id": "automation.evening"},
        service_data={"skip_condition": False},
    )


def test_extra_actions_must_be_distinct_existing_scenes_and_old_routines_are_preserved(client):
    client.app.state.store.set("home_modes", '{"night":"demo-automation.evening"}')
    for primary, extras, status in [
        (None, ["scene.dark"], 422),
        ("scene.soft", ["reg-scene.soft"], 422),
        ("scene.soft", ["scene.dark", "reg-scene.dark"], 422),
        ("scene.soft", ["automation.evening"], 422),
        ("scene.soft", ["light.living_pendant"], 422),
        ("scene.soft", ["scene.missing"], 404),
    ]:
        assert client.put(MODE, json={"control_id": primary, "scene_ids": extras}).status_code == status
    assert client.get("/api/home/preferences").json()["modes"]["night"] == "demo-automation.evening"
    assert client.post(RUN, json={"confirmed": True}).json()["status"] == "simulated"
