"""Run inside a fresh HA process with a deterministic, scoped Bermuda service."""

import asyncio
from datetime import UTC, datetime
import importlib
import json
from pathlib import Path
import sys
from types import SimpleNamespace

from homeassistant import loader
from homeassistant.bootstrap import async_from_config_dict
from homeassistant.components.sensor import DATA_COMPONENT
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant, SupportsResponse, callback

DOMAIN = "domosenso_ble_reception"
ENTITY = "sensor.floorplan_ble_reception"
RECEIVER = "02:00:00:00:00:10"
WATCH = "02:00:00:00:00:20"
ROTATED = "02:00:00:00:00:21"
TRACKER = "device_tracker.private_ble_device_demo"
CONFIG = {DOMAIN: {"receivers": {RECEIVER: "hall"},
                   "watches": {"watch_a": {"label": "Alex", "selectors": [WATCH]}}}}


async def run(stage):
    hass = HomeAssistant("/config")
    loader.async_setup(hass)
    # HA's scheduler and file storage still run normally. Advance only the recorder's clock.
    package = importlib.import_module(f"custom_components.{DOMAIN}.sensor")
    clock = [1200, 100] if stage != "resume" else [1265, 165]
    package.time = lambda: clock[0]
    package.monotonic = lambda: clock[1]
    package.async_current_scanners = lambda _: [
        SimpleNamespace(source=RECEIVER, scanning=True, time_since_last_detection=lambda: 0),
    ]
    calls = []
    published_calls = []
    aliases = {TRACKER: None}

    @callback
    def service_event(event):
        if event.data["domain"] == "bermuda":
            published_calls.append(event)

    hass.bus.async_listen(EVENT_CALL_SERVICE, service_event)

    async def dump(call):
        if stage == "private_rotation":
            address = aliases[TRACKER]
            assert address and call.data["addresses"] == address
            stamps = [118] if address == WATCH else [128]
        else:
            address = WATCH
            assert call.data["addresses"] == WATCH
            stamps = [108] if stage != "resume" else [168, 108]
        calls.append(clock[1])
        if stage == "failed_read":
            raise ValueError(WATCH)
        return {address: {"adverts": {"sample": {
            "scanner_sends_stamps": True, "scanner_address": RECEIVER, "area_id": "hall",
            "hist_stamp": stamps, "hist_rssi": [-61] * len(stamps),
        }}}}

    hass.services.async_register("bermuda", "dump_devices", dump, supports_response=SupportsResponse.ONLY)
    coordinator = SimpleNamespace(pb_state_sources=aliases, service_dump_devices=dump)
    package._bermuda_coordinator = lambda _: coordinator
    config = CONFIG
    if stage == "private_rotation":
        config = {DOMAIN: {**CONFIG[DOMAIN], "watches": {"watch_a": {"label": "Alex", "selectors": [TRACKER]}}}}
    if stage == "collision":
        config = {**CONFIG, "template": [{"sensor": [{
            "name": "Floorplan BLE reception", "default_entity_id": ENTITY, "unique_id": "previous_template_provider",
            "state": "legacy",
        }]}]}
    try:
        assert await async_from_config_dict(config, hass)
        await hass.async_start()
        await hass.async_block_till_done()
        if stage == "collision":
            assert hass.states.get(ENTITY).state == "legacy"
            assert hass.states.get(f"{ENTITY}_2") is None
            assert not calls
            return
        entity = hass.data[DATA_COMPONENT].get_entity(ENTITY)
        assert isinstance(entity, package.ReceptionSensor)
        state = hass.states.get(ENTITY)
        assert state.state == ("ready" if stage == "resume" else "collecting")
        initial = state.attributes["devices"][0]["counts"]["hall"]
        assert initial == (1 if stage == "resume" else 0), initial
        if stage == "private_rotation":
            for tick, address in [(1210, None), (1220, WATCH), (1230, ROTATED), (1260, ROTATED)]:
                clock[:] = [tick, tick - 1100]
                aliases[TRACKER] = address
                await entity._poll(datetime.fromtimestamp(tick, UTC))
            state = hass.states.get(ENTITY)
            assert state.attributes["devices"][0]["counts"] == {"hall": 2}
            assert len(calls) == 3 and not published_calls
            return
        if stage in ("failed_write", "remove"):
            clock[:] = [1210, 110]
            await entity._poll(datetime.fromtimestamp(1210, UTC))
            dest = Path("/config/.storage", DOMAIN)
            if stage == "remove":
                await entity.async_will_remove_from_hass()
                checkpoint = json.loads(dest.read_text())
                assert checkpoint["data"]["minutes"]["20"]["counts"] == {"watch_a": {"hall": 1}}
                await entity._poll(datetime.fromtimestamp(1220, UTC))
                assert len(calls) == 1
                return
            dest.mkdir(parents=True)
            clock[:] = [1260, 160]
            await entity._poll(datetime.fromtimestamp(1260, UTC))
            assert hass.states.get(ENTITY).state == "collecting", "Published history despite a failed atomic write"
            dest.rmdir()
            clock[:] = [1270, 170]
            await entity._poll(datetime.fromtimestamp(1270, UTC))
            assert hass.states.get(ENTITY).state == "ready" and dest.is_file()
            return
        if stage == "failed_read":
            clock[:] = [1260, 160]
            await entity._poll(datetime.fromtimestamp(1260, UTC))
            state = hass.states.get(ENTITY)
            assert state.attributes["devices"][0]["available"] is False
            assert state.attributes["coverage"]["successful_polls"] == 0
            assert len(calls) == 1 and not published_calls
            return
        for tick in ([1210, 1220, 1260] if stage == "start" else [1270, 1280, 1320]):
            clock[:] = [tick, tick - 1100]
            await entity._poll(datetime.fromtimestamp(tick, UTC))
        state = hass.states.get(ENTITY)
        assert state.state == "ready"
        assert state.attributes["devices"][0]["counts"] == {"hall": 1 if stage == "start" else 2}
        assert state.attributes["devices"][0]["minutes"] == {"hall": 1 if stage == "start" else 2}
        assert state.attributes["receivers"] == ["hall"]
        assert all(address not in repr(state.attributes) for address in (RECEIVER, WATCH))
        await hass.async_block_till_done()
        assert len(calls) == 3 and hass.states.get(f"{ENTITY}_2") is None
        assert not published_calls, "A service-call event exposed private Bermuda selectors"
        saved = json.loads(Path("/config/.storage", DOMAIN).read_text())
        assert all(address not in repr(saved) for address in (RECEIVER, WATCH))
    finally:
        await hass.async_stop(force=True)


sys.path.insert(0, "/config")
asyncio.run(run(sys.argv[1]))
print("BLE reception runtime:", sys.argv[1], "passed")
