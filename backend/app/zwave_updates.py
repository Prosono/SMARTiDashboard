"""Check the local Z-Wave JS server against Core, independently of app version numbers."""

import asyncio
import json
import re
import time
from pathlib import Path

import websockets
from fastapi import HTTPException
from websockets.exceptions import WebSocketException

from .ha import HAError
from .radio_status import controller_status
from .system_operations import Supervisor

OFFICIAL = "core_zwave_js"
COMMUNITY = "a0d7b954_zwavejs2mqtt"
ENDPOINTS = {f"ws://{slug.replace('_', '-')}:3000": slug for slug in (OFFICIAL, COMMUNITY)}
ENTRIES = Path("/homeassistant/.storage/core.config_entries")
JOURNAL = "zwave_compatibility_update"
# Verified from Core's pinned zwave-js-server-python and the server bundled in
# each app. Never extrapolate a Core threshold to a new release series.
CORE_SCHEMA = {
    (2025, 12): (44, 44),
    **{(2026, n): (44, 44) for n in range(1, 6)},
    (2026, 6): (47, 48),
    (2026, 7): (49, 49),
    **{(2026, n): (49, 50) for n in range(8, 11)},
    (2026, 11): (51, 51),
    (2026, 12): (52, 52),
}
# Minimum server, official app, and community app known to support the schema.
FLOORS = {
    44: ((3, 2, 1), (0, 20, 0), (4, 8, 0)),
    47: ((3, 7, 0), (1, 3, 0), (7, 2, 2)),
    49: ((3, 9, 0), (1, 4, 0), (7, 4, 0)),
    51: ((3, 11, 0), (1, 9, 0), (7, 7, 1)),
    52: ((3, 12, 0), (1, 11, 0), (7, 9, 0)),
    53: ((3, 13, 0), (1, 13, 0), (7, 10, 0)),
}


def version(value):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,6}(?:\.[0-9]{1,6}){2}", value):
        return tuple(map(int, value.split(".")))
    return ()


def local_app(url):
    return ENDPOINTS.get(str(url).lower().removesuffix("/"))


def failed_entry_app(entry_id):
    # network_status is not available for setup_retry. Only extract this entry's
    # binding, never log or return any of the settings or connect to a stored URL.
    records = json.loads(ENTRIES.read_bytes())["data"]["entries"]
    for item in records:
        if (
            item.get("domain") == "zwave_js"
            and item.get("entry_id") == entry_id
            and not item.get("disabled_by")
        ):
            data = item["data"]
            if data.get("use_addon") is True:
                return OFFICIAL
            return local_app(data.get("url"))
    return None


async def server_schema(slug):
    # Read only the initial version frame. No initialize, pairing or control commands.
    endpoint = next(url for url, app in ENDPOINTS.items() if app == slug)
    async with asyncio.timeout(5):
        async with websockets.connect(
            endpoint, proxy=None, open_timeout=3, close_timeout=1, max_size=8192
        ) as socket:
            hello = json.loads(await socket.recv())
            low, high = hello.get("minSchemaVersion"), hello.get("maxSchemaVersion")
            if (
                hello.get("type") != "version"
                or not hello.get("serverVersion")
                or type(low) is not int
                or type(high) is not int
                or not 0 <= low <= high
            ):
                raise ValueError("unknown_schema")
            return low, high


def job_active(jobs, slug):
    return any(
        (not job.get("done") and job.get("reference") == slug) or job_active(job.get("child_jobs", []), slug)
        for job in jobs
    )


class ZWaveUpdates:
    def __init__(self, settings, ha, store, resetting):
        self.enabled = settings.mode == "live" and settings.ingress
        self.ha, self.store, self.resetting = ha, store, resetting
        self.supervisor = Supervisor(settings)
        self.lock = asyncio.Lock()

    def pending(self, slug=None):
        record = json.loads(self.store.get(JOURNAL, "null"))
        if record is not None and (
            not isinstance(record, dict)
            or record.get("slug") not in (COMMUNITY, OFFICIAL)
            or not version(record.get("to"))
            or not isinstance(record.get("started"), (int, float))
        ):
            raise ValueError("invalid_update_journal")
        if record and (slug is None or record["slug"] == slug):
            return record
        return None

    def active(self, slug):
        if slug not in (COMMUNITY, OFFICIAL):
            return False
        try:
            attempt = self.pending(slug)
        except ValueError:
            return True
        return bool(attempt and time.time() - attempt["started"] < 600)

    async def check(self, target=None, *, preview=False):
        """Only repair a *running* mismatch during a check. A target needs install consent."""
        if not self.enabled:
            return None
        async with self.lock:
            try:
                if self.resetting():
                    return "busy"
                if not self.ha.connected:
                    return "unknown"
                entries = await self.ha.request("config_entries/get", domain="zwave_js")
                enabled = [e for e in entries if e.get("domain") == "zwave_js" and not e.get("disabled_by")]
                pending = self.pending()
                if pending:
                    status = await self.reconcile(pending, enabled)
                    if status:
                        return status
                result = None
                for entry in enabled:
                    status = await self.inspect(entry, target, preview)
                    if status in ("blocked", "busy", "updating", "external"):
                        return status
                    if not result or status != "compatible":
                        result = status
                return result
            except (
                HTTPException,
                HAError,
                WebSocketException,
                OSError,
                ValueError,
                KeyError,
                TypeError,
                AttributeError,
            ):
                # Never fall through to a Core install on failed preflight.
                return "blocked"

    async def inspect(self, entry, target, preview):
        entry_id = entry["entry_id"]
        required = CORE_SCHEMA.get(version(target)[:2], (None, None))[0]
        loaded = entry.get("state") == "loaded"
        if loaded:
            # A loaded integration has already negotiated the current Core protocol.
            if required is None:
                return "compatible" if not target else "unknown"
            network = await self.ha.request("zwave_js/network_status", entry_id=entry_id)
            controller = controller_status(network)
            server = version(controller["server_version"])
            if not server or not controller["connected"]:
                return "unknown"
            if server >= FLOORS[required][0]:
                return "compatible"
            slug = local_app(network["client"].get("ws_server_url"))
            if not slug:
                return "external"
            if not controller["ready"]:
                return "busy"
        else:
            key = entry.get("error_reason_translation_key")
            reason = str(entry.get("reason") or "")
            if key == "server_version_too_new":
                return "core_required"
            if entry.get("state") not in {"setup_retry", "setup_error"} or not (
                key in {"invalid_server_version", "addon_invalid_server_version"}
                or reason.startswith("Invalid server version:")
            ):
                return "unknown"
            # Older Core uses the same error for a too-new and a too-old server.
            # Confirm direction against the *running* server before writing.
            slug = await asyncio.to_thread(failed_entry_app, entry_id)
            if not slug:
                return "external"
            minimum, maximum = CORE_SCHEMA.get(version(self.ha.version)[:2], (None, None))
            match = re.search(r"at least api schema (\d{1,4})\b", reason, re.I)
            if match:
                minimum = int(match[1])
            if not minimum:
                return "blocked"
            low, high = await server_schema(slug)
            if maximum and low > maximum:
                return "core_required"
            if high >= minimum:
                # HA may still show the previous failure while retrying an
                # independently updated server. Wait for a fresh loaded entry.
                return "updating"
            required = max(minimum, required or 0) if not preview else minimum
        return await self.upgrade(slug, entry_id, required, preview=preview and loaded)

    async def upgrade(self, slug, entry_id, required, *, preview):
        info = await self.supervisor.request("GET", f"/addons/{slug}/info")
        if info.get("slug") != slug or info.get("hostname") != slug.replace("_", "-"):
            return "blocked"
        latest, installed = version(info.get("version_latest")), version(info.get("version"))
        if (
            info.get("state") != "started"
            or info.get("update_available") is not True
            or info.get("available") is False
            or not installed
            or latest <= installed
            or (required in FLOORS and latest < FLOORS[required][1 if slug == OFFICIAL else 2])
        ):
            return "blocked"
        await self.supervisor.request("GET", f"/store/addons/{slug}/availability")
        jobs = await self.supervisor.request("GET", "/jobs/info")
        if job_active(jobs["jobs"], slug):
            return "updating"
        if self.resetting() or self.store.get("pairing_active") or not self.ha.connected:
            return "busy"
        if preview:
            return "required"
        # A lost HTTP reply, concurrent browser, or reboot must not replay the same install.
        attempt = {
            "slug": slug,
            "entry": entry_id,
            "from": info["version"],
            "to": info["version_latest"],
            "started": time.time(),
            "required": required,
        }
        self.store.set(JOURNAL, json.dumps(attempt))
        try:
            result = await self.supervisor.request(
                "POST", f"/store/addons/{slug}/update", {"backup": True, "background": True}
            )
            if result.get("job_id"):
                self.store.set(JOURNAL, json.dumps({**attempt, "job": result["job_id"]}))
        except HTTPException:
            # The job can outlive the HTTP request. Reconcile via installed state.
            pass
        return "updating"

    async def reconcile(self, attempt, entries):
        slug = attempt["slug"]
        entry = next((e for e in entries if e["entry_id"] == attempt["entry"]), None)
        if not entry:
            self.store.set(JOURNAL, "null")
            return None
        info = await self.supervisor.request("GET", f"/addons/{slug}/info")
        if info.get("slug") != slug:
            return "blocked"
        if (
            version(info.get("version")) >= version(attempt["to"])
            and info.get("state") == "started"
            and entry.get("state") == "loaded"
        ):
            network = await self.ha.request("zwave_js/network_status", entry_id=attempt["entry"])
            client = network["client"]
            floor = FLOORS.get(attempt["required"])
            if (
                local_app(client.get("ws_server_url")) == slug
                and client.get("state") == "connected"
                and (not floor or version(client.get("server_version")) >= floor[0])
            ):
                self.store.set(JOURNAL, "null")
                return None
        if self.active(slug):
            if attempt.get("job"):
                jobs = (await self.supervisor.request("GET", "/jobs/info"))["jobs"]
                if any(j.get("uuid") == attempt["job"] and j.get("done") and j.get("errors") for j in jobs):
                    self.store.set(JOURNAL, json.dumps({**attempt, "started": 0}))
                    return "blocked"
            return "updating"
        if version(info.get("version_latest")) > version(attempt["to"]):
            self.store.set(JOURNAL, "null")
            return None
        return "blocked"

    async def before_install(self, target):
        """Wait for the app restart and HA reconnection before restarting the system."""
        status = await self.check(target)
        if status == "updating":
            try:
                async with asyncio.timeout(180):
                    while status == "updating":
                        await asyncio.sleep(3)
                        status = await self.check(target)
            except TimeoutError:
                status = "blocked"
        if status in {"blocked", "busy", "external", "required"} or (
            status == "unknown" and version(target)[:2] in CORE_SCHEMA
        ):
            raise HTTPException(409, "zwave_update_required")
