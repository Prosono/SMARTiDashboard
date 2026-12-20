"""Local compatibility and update-order contracts, without contacting a real hub."""

import asyncio
import json
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from app import zwave_updates as zw
from app.storage import Store
from app.system_operations import Supervisor
from fastapi import HTTPException
from test_management import live  # noqa: F401

CURRENT = "2026.11.3"
TARGET = "2026.12.3"
CHECK = "/api/manage/apps/self-update/check"
INSTALL = "/api/manage/updates/update.core/install"


class Radio:
    def __init__(self, slug=zw.COMMUNITY):
        self.writes, self.jobs = [], []
        self.entry = {"domain": "zwave_js", "entry_id": "radio", "state": "loaded"}
        self.info = {
            "slug": slug,
            "version": "7.8.2" if slug == zw.COMMUNITY else "1.10.0",
            "version_latest": "7.10.0" if slug == zw.COMMUNITY else "1.13.0",
            "update_available": True,
            "available": True,
            "hostname": slug.replace("_", "-"),
            "state": "started",
        }
        self.url = f"ws://{self.info['hostname']}:3000"
        self.network = {
            "client": {"state": "connected", "server_version": "3.11.0", "ws_server_url": self.url},
            "controller": {"inclusion_state": 0},
        }

    async def request(self, kind, **data):
        if kind == "config_entries/get":
            assert data == {"domain": "zwave_js"}
            return [self.entry]
        assert kind == "zwave_js/network_status" and data == {"entry_id": "radio"}
        return self.network

    async def supervisor(self, method, path, data=None):
        slug = self.info["slug"]
        if method == "GET":
            if path == "/jobs/info":
                return {"jobs": self.jobs}
            if path == f"/addons/{slug}/info":
                return self.info.copy()
            if path == "/addons/self/info":
                return {"slug": "example_smarti", "version": "1", "version_latest": "2"}
            assert path == f"/store/addons/{slug}/availability"
            return {}
        if path == "/store/reload":
            return {}
        assert method == "POST" and path == f"/store/addons/{slug}/update"
        self.writes.append((slug, data))
        return {"job_id": "radio-update"}

    def finish(self):
        self.info.update(version=self.info["version_latest"], update_available=False)
        self.entry["state"] = "loaded"
        self.network["client"]["server_version"] = "3.13.0"


@pytest.fixture
def radio(tmp_path, monkeypatch):
    radio = Radio()
    radio.ha = SimpleNamespace(connected=True, version=TARGET, request=radio.request)
    settings = SimpleNamespace(mode="live", ingress=True)
    radio.guard = zw.ZWaveUpdates(settings, radio.ha, Store(tmp_path / "hub.db"), lambda: False)
    radio.guard.supervisor.request = radio.supervisor
    path = tmp_path / "core.config_entries"
    monkeypatch.setattr(zw, "ENTRIES", path)
    entry = {**radio.entry, "data": {"url": radio.url, "secret": "do-not-expose"}}
    path.write_text(json.dumps({"data": {"entries": [entry]}}))
    monkeypatch.setattr(zw, "server_schema", AsyncMock(return_value=(0, 51)))
    return radio


def mismatch(radio):
    radio.entry.update(
        state="setup_retry",
        reason="Invalid server version: Z-Wave JS Server version (3.11.0) is incompatible. "
        "Update the Z-Wave JS Server to a version that supports at least api schema 52",
    )


async def test_repair_running_mismatch_once_across_concurrent_checks_and_restart(radio):
    mismatch(radio)
    guard = radio.guard
    assert await asyncio.gather(guard.check(), guard.check(preview=True)) == ["updating", "updating"]
    assert radio.writes == [(zw.COMMUNITY, {"backup": True, "background": True})]
    assert "do-not-expose" not in guard.store.get(zw.JOURNAL)
    fresh = zw.ZWaveUpdates(SimpleNamespace(mode="live", ingress=True), radio.ha, guard.store, lambda: False)
    fresh.supervisor.request = radio.supervisor
    assert await fresh.check() == "updating"
    radio.info["version"] = radio.info["version_latest"]
    assert await fresh.check() == "updating"  # app version alone is not proof
    radio.finish()
    assert await fresh.check() == "compatible"
    assert not fresh.pending()
    assert len(radio.writes) == 1


@pytest.mark.parametrize("slug", [zw.COMMUNITY, zw.OFFICIAL])
async def test_check_previews_target_and_does_not_upgrade_a_compatible_server(slug, tmp_path):
    r = Radio(slug)
    ha = SimpleNamespace(connected=True, version=CURRENT, request=r.request)
    guard = zw.ZWaveUpdates(
        SimpleNamespace(mode="live", ingress=True), ha, Store(tmp_path / "db"), lambda: False
    )
    guard.supervisor.request = r.supervisor
    assert await guard.check() == "compatible"
    assert await guard.check(CURRENT) == "compatible"
    assert await guard.check(TARGET, preview=True) == "required"
    assert await guard.check("2030.1.1", preview=True) == "unknown"
    assert not r.writes
    assert await guard.check(TARGET) == "updating"
    assert r.writes == [(slug, {"backup": True, "background": True})]
    r.finish()
    await guard.before_install(TARGET)
    assert not guard.pending()


async def test_unrelated_connection_errors_and_newer_servers_never_trigger_update(radio):
    radio.entry.update(state="setup_retry", reason="Failed to connect: timed out")
    assert await radio.guard.check() == "unknown"
    mismatch(radio)
    zw.server_schema.return_value = (53, 53)
    assert await radio.guard.check() == "core_required"
    radio.entry["error_reason_translation_key"] = "server_version_too_new"
    assert await radio.guard.check() == "core_required"
    radio.entry["disabled_by"] = "user"
    assert await radio.guard.check() is None
    assert not radio.writes


async def test_external_server_cannot_trigger_a_local_write(radio):
    radio.network["client"]["ws_server_url"] = "ws://remote:3000"
    assert await radio.guard.check(TARGET) == "external"
    mismatch(radio)
    zw.ENTRIES.write_text(zw.ENTRIES.read_text().replace(radio.url, "ws://remote:3000"))
    assert await radio.guard.check() == "external"
    zw.server_schema.assert_not_awaited()
    assert not radio.writes


@pytest.mark.parametrize(
    "change",
    [
        {"version_latest": "7.6.0"},
        {"version_latest": "7.8.3"},
        {"version_latest": "dev"},
        {"hostname": "untrusted"},
        {"update_available": False},
        {"state": "stopped"},
        {"available": False},
    ],
)
async def test_unavailable_or_unsuitable_candidate_blocks_system_update(radio, change):
    radio.info.update(change)
    with pytest.raises(HTTPException, match="zwave_update_required"):
        await radio.guard.before_install(TARGET)
    assert not radio.writes


async def test_dont_interrupt_pairing_resets_or_supervisor_jobs(radio):
    radio.guard.store.set("pairing_active", '{"provider":"zwave_js"}')
    assert await radio.guard.check(TARGET) == "busy"
    radio.guard.store.set("pairing_active", "")
    radio.network["controller"]["inclusion_state"] = 1
    assert await radio.guard.check(TARGET) == "busy"
    radio.network["controller"]["inclusion_state"] = 0
    radio.jobs = [{"child_jobs": [{"reference": zw.COMMUNITY, "done": False}]}]
    assert await radio.guard.check(TARGET) == "updating"
    radio.jobs.clear()
    radio.guard.resetting = lambda: True
    await radio.guard.check(TARGET)
    assert not radio.writes


async def test_unconfirmed_dispatch_is_not_replayed(radio):
    mismatch(radio)

    async def lost(method, path, data=None):
        result = await radio.supervisor(method, path, data)
        if method == "POST":
            raise HTTPException(502)
        return result

    guard = radio.guard
    guard.supervisor.request = lost
    assert await guard.check() == "updating"
    guard.store.set(zw.JOURNAL, json.dumps({**guard.pending(), "started": time.time() - 1000}))
    assert await guard.check() == "blocked"
    assert len(radio.writes) == 1


@pytest.mark.parametrize("revoke", [False, True])
def test_approved_core_install_waits_for_radio_and_rechecks_approval(live, monkeypatch, revoke):  # noqa: F811
    client, ha = live
    r = Radio()
    ha.version = CURRENT
    ha.states["update.core"]["attributes"].update(
        installed_version=CURRENT, latest_version=TARGET, supported_features=11
    )
    management = client.app.state.management
    management.zwave.enabled = True
    original = ha.request

    async def request(kind, **data):
        if kind in {"config_entries/get", "zwave_js/network_status"}:
            return await r.request(kind, **data)
        if kind == "call_service":
            assert r.writes and not management.zwave.pending()
        return await original(kind, **data)

    async def supervisor(self, method, path, data=None):
        result = await r.supervisor(method, path, data)
        if path.endswith("/update"):
            r.finish()
        return result

    def approval(request):
        allow = not revoke or not r.writes
        return httpx.Response(
            200, json={"releases": [{"component": "core", "version": TARGET}] if allow else []}
        )

    management.update_approval.transport = httpx.MockTransport(approval)
    management.update_approval.checked = 0
    monkeypatch.setattr(ha, "request", request)
    monkeypatch.setattr(Supervisor, "request", supervisor)
    assert client.get("/api/manage/updates").is_success
    assert client.post(CHECK).json()["zwave"] == "required"
    assert client.post(INSTALL, json={"version": "old"}).status_code == 409
    assert not r.writes
    response = client.post(INSTALL, json={"version": TARGET, "backup": True})
    assert response.status_code == (409 if revoke else 200)
    assert r.writes == [(zw.COMMUNITY, {"backup": True, "background": True})]
    calls = [data["service_data"] for kind, data in ha.calls if kind == "call_service"]
    assert calls == ([] if revoke else [{"entity_id": "update.core", "version": TARGET, "backup": True}])


async def test_known_mismatch_and_unavailable_supervisor_cannot_fall_through_to_core(radio):
    mismatch(radio)
    radio.guard.supervisor.request = AsyncMock(side_effect=HTTPException(502))
    with pytest.raises(HTTPException, match="zwave_update_required"):
        await radio.guard.before_install(TARGET)
    assert not radio.writes
    radio.guard.store.set(zw.JOURNAL, "invalid")
    assert await radio.guard.check() == "blocked"


async def test_verification_waits_for_a_live_entry_and_checks_remaining_target_requirement(radio):
    radio.ha.version = CURRENT
    radio.entry.update(state="setup_retry", reason="Invalid server version: at least api schema 51")
    assert await radio.guard.check(TARGET) == "updating"
    assert not radio.writes
    radio.entry["state"] = "loaded"
    assert await radio.guard.check(TARGET) == "updating"
    assert len(radio.writes) == 1
    radio.jobs = [{"uuid": "radio-update", "done": True, "errors": ["failed"]}]
    assert await radio.guard.check(TARGET) == "blocked"
    assert not radio.guard.active(zw.COMMUNITY)
    assert await radio.guard.check(TARGET) == "blocked"
    assert len(radio.writes) == 1


async def test_future_core_uses_live_schema_diagnostic_with_no_guessed_threshold(radio):
    radio.ha.version = "2027.1.0"
    radio.entry.update(state="setup_retry", reason="Invalid server version: at least api schema 53")
    assert await radio.guard.check(preview=True) == "updating"
    assert len(radio.writes) == 1


async def test_handshake_reads_only_local_version_packet(monkeypatch):
    from contextlib import asynccontextmanager

    packet = {"type": "version", "serverVersion": "3.11.0", "minSchemaVersion": 0, "maxSchemaVersion": 51}

    @asynccontextmanager
    async def connect(url, **options):
        assert url == "ws://a0d7b954-zwavejs2mqtt:3000"
        assert options["proxy"] is None
        yield SimpleNamespace(recv=AsyncMock(return_value=json.dumps(packet)))

    monkeypatch.setattr(zw.websockets, "connect", connect)
    assert await zw.server_schema(zw.COMMUNITY) == (0, 51)
    for bad in ({"minSchemaVersion": 55}, {"type": "event"}, {"maxSchemaVersion": True}):
        with pytest.raises(ValueError, match="unknown_schema"):
            old = packet.copy()
            packet.update(bad)
            await zw.server_schema(zw.COMMUNITY)
        packet.update(old)


def test_live_update_check_repairs_current_mismatch_without_installing_core(live, radio, monkeypatch):  # noqa: F811
    client, ha = live
    management = client.app.state.management
    management.zwave.enabled = True
    mismatch(radio)
    ha.version = TARGET
    # Core is already up to date. Only the server needs to be repaired.
    ha.states["update.core"]["state"] = "off"
    ha.states["update.core"]["attributes"].update(installed_version=TARGET, latest_version=TARGET)
    original = ha.request

    async def request(kind, **data):
        if kind in {"config_entries/get", "zwave_js/network_status"}:
            return await radio.request(kind, **data)
        return await original(kind, **data)

    async def supervisor(self, method, path, data=None):
        return await radio.supervisor(method, path, data)

    monkeypatch.setattr(ha, "request", request)
    monkeypatch.setattr(Supervisor, "request", supervisor)
    assert client.get("/api/manage/updates").is_success
    assert client.post(CHECK, headers={"x-csrf-token": "bad"}).status_code == 403
    assert not radio.writes
    for _ in range(2):
        response = client.post(CHECK)
        assert response.json()["zwave"] == "updating"
        assert "do-not-expose" not in response.text
    assert radio.writes == [(zw.COMMUNITY, {"backup": True, "background": True})]
    radio.finish()
    assert client.post(CHECK).json()["zwave"] == "compatible"
    assert not any(kind == "call_service" for kind, _ in ha.calls)
