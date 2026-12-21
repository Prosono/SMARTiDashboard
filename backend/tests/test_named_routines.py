"""User-defined routine shortcuts must stay independent of their linked HA objects."""

import json
from unittest.mock import AsyncMock

import pytest
from test_api import login
from test_management import client as home_client  # noqa: F401

MODES = "/api/home/modes"
ID = "f" * 32
BODY = {"id": ID, "name": "  Film og popcorn 🍿  ", "control_id": "scene.film"}


@pytest.fixture
def client(home_client):  # noqa: F811
    ha = home_client.app.state.ha
    for eid in ["scene.film", "scene.dark"]:
        ha.states[eid] = {"state": "unknown", "attributes": {"friendly_name": "Movie"}}
        ha.entities[eid] = {"id": f"reg-{eid}", "entity_id": eid}
    ha.request = AsyncMock()
    return home_client


def preferences(client):
    return client.get("/api/home/preferences").json()


def test_preserves_old_actions_removes_all_defaults_and_supports_many_shortcuts(client):
    bindings = {"night": ["demo-automation.evening", "reg-scene.dark"], "home": "reg-scene.film"}
    client.app.state.store.set("home_modes", json.dumps(bindings))
    assert client.patch(f"{MODES}/night", json={"name": "  God natt  "}).is_success
    prefs = preferences(client)
    assert prefs["routines"][2] == {"id": "night", "name": "God natt"}
    assert prefs["modes"] == {"night": "demo-automation.evening", "home": "reg-scene.film"}
    assert prefs["mode_scenes"] == {"night": ["reg-scene.dark"]}
    for item in prefs["routines"]:
        assert client.delete(f"{MODES}/{item['id']}").is_success
    assert preferences(client)["routines"] == []
    assert preferences(client)["modes"] == {}
    assert client.put(f"{MODES}/night", json={"control_id": "scene.film"}).status_code == 404
    assert client.post(f"{MODES}/night/run", json={"confirmed": True}).status_code == 409
    for index in range(25):
        item = BODY | {"id": f"{index:032x}", "name": f"Min rutine {index}"}
        assert client.post(MODES, json=item).is_success
    assert [item["name"] for item in preferences(client)["routines"]] == [
        f"Min rutine {i}" for i in range(25)
    ]
    assert client.app.state.ha.states["scene.film"]["attributes"]["friendly_name"] == "Movie"
    client.app.state.ha.request.assert_not_awaited()


def test_retries_do_not_duplicate_and_only_confirmed_targets_run(client, monkeypatch):
    ha = client.app.state.ha
    monkeypatch.setattr(client.app.state.auth.settings, "mode", "live")
    url = f"{MODES}/{ID}"
    for _ in range(2):
        assert client.post(MODES, json=BODY).is_success
    assert len(preferences(client)["routines"]) == 5
    assert preferences(client)["routines"][-1] == {"id": ID, "name": "Film og popcorn 🍿"}
    assert client.post(MODES, json=BODY | {"name": "Overwritten"}).status_code == 409
    assert client.post(url + "/run", json={"confirmed": True}).status_code == 409
    assert client.put(url, json={"control_id": "scene.dark", "scene_ids": ["scene.film"]}).is_success
    assert client.patch(url, json={"name": "På kino"}).is_success
    assert preferences(client)["routines"][-1] == {"id": ID, "name": "På kino"}
    request = {"confirmed": True, "target_ids": ["reg-scene.film"]}
    assert client.post(url + "/run", json=request).status_code == 409
    ha.request.assert_not_awaited()
    request["target_ids"] = ["reg-scene.dark", "reg-scene.film"]
    assert client.post(url + "/run", json=request).is_success
    assert [c.kwargs["target"]["entity_id"] for c in ha.request.await_args_list] == [
        "scene.dark",
        "scene.film",
    ]
    assert client.delete(url).is_success
    assert client.post(url + "/run", json=request).status_code == 409
    assert ha.request.await_count == 2


def test_invalid_and_unprivileged_changes_do_not_modify_the_list(client):
    before = preferences(client)
    for invalid in [
        {"name": "    "},
        {"name": "x" * 81},
        {"name": "line\nbreak"},
        {"id": "home"},
        {"id": "not/a/path"},
        {"control_id": "light.living_pendant"},
        {"scene_ids": ["reg-scene.film"]},
    ]:
        assert client.post(MODES, json=BODY | invalid).status_code == 422
    assert client.patch(f"{MODES}/away", json={"name": ""}).status_code == 422
    assert client.put(f"{MODES}/away", json={"control_id": "scene.film", "name": " "}).status_code == 422
    assert client.post(
        "/api/users", json={"name": "resident", "password": "resident-password-long"}
    ).is_success
    client.post("/api/logout")
    login(client, "resident", "resident-password-long")
    assert client.post(MODES, json=BODY).status_code == 403
    assert client.patch(f"{MODES}/home", json={"name": "New"}).status_code == 403
    assert client.delete(f"{MODES}/home").status_code == 403
    assert preferences(client)["routines"] == before["routines"]
