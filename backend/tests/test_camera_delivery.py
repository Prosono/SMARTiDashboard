import asyncio
from types import SimpleNamespace

import httpx
import pytest
from app.camera_stream import CameraStreams, available_camera
from app.ha import HomeAssistant
from fastapi import HTTPException


async def camera():
    async def request(kind, **data):
        assert kind == "camera/stream" and data["_timeout"] == 30
        return {"url": "/api/hls/abcdef/master_playlist.m3u8"}

    streams = CameraStreams(
        SimpleNamespace(
            connected=True, http_url="http://ha/api/", token="private-camera-bearer", request=request
        )
    )
    started = await streams.start("camera.test", (1, "session"))
    session = streams.session(started["id"], (1, "session"))
    rid = streams.resource(session, "http://ha/api/hls/abcdef/master_playlist.m3u8", "segment/1.m4s")
    await streams.client.aclose()
    return streams, session, rid


def test_camera_lookup_checks_only_the_bound_camera_and_sees_live_changes():
    class CameraOnly(HomeAssistant):
        def controls(self):
            raise AssertionError("Video parts should not normalize the whole home")

    ha = CameraOnly("http://ha", "private-camera-bearer")
    ha.connected = True
    ha.states["camera.test"] = {"state": "idle", "attributes": {"access_token": "private"}}
    ha.entities["camera.test"] = {"id": "registry-id"}
    ha.states["sensor.test"] = {"state": "42"}
    ha.entities["sensor.test"] = {"id": "other-id"}
    camera = available_camera(ha, "registry-id")
    assert camera.entity_id == "camera.test"
    assert available_camera(ha, camera.entity_id) == camera
    assert "access_token" not in camera.attributes
    for invalid in ("nonexistent", "other-id", "sensor.test", "camera.missing"):
        with pytest.raises(HTTPException) as error:
            available_camera(ha, invalid)
        assert error.value.status_code == 404
    ha.connected = False
    with pytest.raises(HTTPException) as error:
        available_camera(ha, camera.entity_id)
    assert error.value.status_code == 503
    ha.connected = True
    for state in ("unavailable", "unknown"):
        ha.states[camera.entity_id]["state"] = state
        with pytest.raises(HTTPException) as error:
            available_camera(ha, camera.entity_id)
        assert error.value.status_code == 503
    ha.entities[camera.entity_id]["disabled_by"] = "user"
    with pytest.raises(HTTPException) as error:
        available_camera(ha, camera.entity_id)
    assert error.value.status_code == 404


async def test_repeated_hls_urls_reuse_their_opaque_id_and_expire_in_both_indexes():
    streams, session, rid = await camera()
    master = "http://ha/api/hls/abcdef/master_playlist.m3u8"
    assert streams.resource(session, master, "segment/1.m4s") == rid
    for index in range(2, 515):
        streams.resource(session, master, f"segment/{index}.m4s")
    assert len(session["resources"]) == len(session["resource_ids"]) == 512
    assert streams.resource(session, master, "segment/1.m4s") != rid
    with pytest.raises(HTTPException) as error:
        streams.source(session, rid, {})
    assert error.value.status_code == 404


async def test_first_playlist_overlaps_player_loading_once_without_prefetching_video():
    streams, _, _ = await camera()
    requested, release = asyncio.Event(), asyncio.Event()
    served = []

    async def reply(request):
        served.append(request.url.path)
        requested.set()
        await release.wait()
        return httpx.Response(200, content=b"#EXTM3U\nsegment/1.m4s\n")

    streams.client = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    try:
        owner = (1, "tab")
        live = await streams.start("camera.test", owner, start_playlist=True)
        await asyncio.wait_for(requested.wait(), 1)
        with pytest.raises(HTTPException):
            streams.session(live["id"], (1, "another-tab"))
        session = streams.session(live["id"], owner)
        rid = live["path"].split("/")[-1]
        read = asyncio.create_task(streams.playlist(session, rid, {}))
        await asyncio.sleep(0)
        release.set()
        data, _ = await read
        assert data.startswith(b"#EXTM3U") and b".m4s" not in data
        assert served == ["/api/hls/abcdef/master_playlist.m3u8"]
        await streams.playlist(session, rid, {})
        assert len(served) == 2  # Live reloads always reach HA.
    finally:
        await streams.close()


async def test_startup_settings_do_not_reuse_a_failed_or_stale_playlist(monkeypatch):
    streams, _, _ = await camera()
    served = []

    def reply(request):
        served.append(request)
        if len(served) == 1:
            return httpx.Response(503)
        return httpx.Response(200, content=b"#EXTM3U\n")

    streams.client = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    try:
        for count in (2, 4):
            owner = (1, "tab")
            live = await streams.start("camera.test", owner, start_playlist=True)
            session = streams.session(live["id"], owner)
            rid, task = session["initial"]
            result = await task
            if result:
                clock = SimpleNamespace(monotonic=lambda: result[0] + 3)
                monkeypatch.setattr("app.camera_stream.time", clock)
            await streams.playlist(session, rid, {})
            assert len(served) == count
    finally:
        await streams.close()


async def test_closing_a_camera_cancels_a_pending_initial_playlist():
    streams, _, _ = await camera()
    requested, closed = asyncio.Event(), asyncio.Event()

    async def reply(request):
        requested.set()
        try:
            await asyncio.Event().wait()
        finally:
            closed.set()

    streams.client = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    try:
        owner = (1, "tab")
        live = await streams.start("camera.test", owner, start_playlist=True)
        session = streams.session(live["id"], owner)
        await asyncio.wait_for(requested.wait(), 1)
        read = asyncio.create_task(streams.playlist(session, live["path"].split("/")[-1], {}))
        await asyncio.sleep(0)
        streams.stop(live["id"])
        await asyncio.wait_for(closed.wait(), 1)
        with pytest.raises(HTTPException) as error:
            await read
        assert error.value.status_code == 404
    finally:
        await streams.close()


async def test_media_first_bytes_arrive_before_the_upstream_segment_finishes():
    streams, session, rid = await camera()
    gate, closed = asyncio.Event(), asyncio.Event()

    class Video(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b"first-fragment"
            await gate.wait()
            yield b"last-fragment"

        async def aclose(self):
            closed.set()

    streams.client = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(200, stream=Video()))
    )
    try:
        response = await streams.media(session, rid, {})
        iterator = response.body_iterator
        assert await asyncio.wait_for(anext(iterator), 0.5) == b"first-fragment"
        assert not gate.is_set()
        await iterator.aclose()
        assert closed.is_set()  # Dismissal releases the upstream socket immediately.
    finally:
        gate.set()
        await streams.close()


async def test_native_and_low_latency_byte_ranges_are_forwarded_without_credentials_leaking():
    streams, session, rid = await camera()
    observed = []

    def reply(request):
        observed.append(request)
        return httpx.Response(206, content=b"init", headers={"Content-Range": "bytes 10-13/100"})

    streams.client = httpx.AsyncClient(transport=httpx.MockTransport(reply))
    try:
        response = await streams.media(session, rid, {"_HLS_part": "1"}, "bytes=10-13")
        assert response.status_code == 206
        assert response.headers["content-range"] == "bytes 10-13/100"
        assert response.headers["cache-control"] == "private, no-store"
        assert b"".join([chunk async for chunk in response.body_iterator]) == b"init"
        assert observed[0].headers["range"] == "bytes=10-13"
        assert observed[0].headers["authorization"] == "Bearer private-camera-bearer"
        assert "private-camera-bearer" not in str(response.headers)
        with pytest.raises(HTTPException) as error:
            await streams.media(session, rid, {}, "bytes=0-1,4-5")
        assert error.value.status_code == 422
        assert len(observed) == 1
    finally:
        await streams.close()


async def test_future_part_not_ready_returns_404_and_invalid_partial_response_is_rejected():
    streams, session, rid = await camera()
    status = 404
    streams.client = httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _: httpx.Response(status, content=b"part"))
    )
    try:
        with pytest.raises(HTTPException) as error:
            await streams.media(session, rid, {})
        assert error.value.status_code == 404
        status = 206
        with pytest.raises(HTTPException) as error:
            await streams.media(session, rid, {}, "bytes=0-3")
        assert error.value.status_code == 502
    finally:
        await streams.close()
