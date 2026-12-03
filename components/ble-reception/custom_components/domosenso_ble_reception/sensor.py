"""Poll scoped Bermuda histories and publish completed minute aggregates."""

import asyncio
from datetime import timedelta
import logging
from pathlib import Path
from time import monotonic, time

from homeassistant.components.bluetooth import async_current_scanners
from homeassistant.components.sensor import SensorEntity
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.json import save_json
from homeassistant.helpers.storage import STORAGE_DIR
from homeassistant.util.json import SerializationError, load_json

from . import DOMAIN, ENTITY_ID, UNIQUE_ID
from .history import History, POLL_SECONDS, parse_dump, resolve_watches

_LOGGER = logging.getLogger(__name__)
_SCANNER_STALE_AFTER = 90
_STORAGE_VERSION = 1


def _write_checkpoint(path, data):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    save_json(path, {"version": _STORAGE_VERSION, "data": data}, private=True, atomic_writes=True)


def _bermuda_coordinator(hass):
    """Resolve the diagnostic handler from the pinned Bermuda runtime layout."""
    entries = hass.config_entries.async_loaded_entries("bermuda")
    if len(entries) != 1:
        return None
    runtime = getattr(entries[0], "runtime_data", None)
    return getattr(runtime, "coordinator", None)


async def async_setup_platform(hass, config, async_add_entities, discovery_info=None):
    """Register the sensor after the integration validates its configuration."""
    if discovery_info is not None:
        async_add_entities([ReceptionSensor(hass.data[DOMAIN])])


class ReceptionSensor(SensorEntity):
    """A completed observation with explicit sampling coverage."""

    _attr_name = "Floorplan BLE reception"
    _attr_should_poll = False
    _attr_unique_id = UNIQUE_ID

    def __init__(self, config):
        self.entity_id = ENTITY_ID
        self._config = config
        self._collector = None
        self._path = None
        self._last_publish = None
        self._lock = asyncio.Lock()
        self._stopping = False
        self._flushed = False

    async def async_added_to_hass(self):
        self._path = self.hass.config.path(STORAGE_DIR, DOMAIN)
        saved = await self.hass.async_add_executor_job(load_json, self._path, None)
        if saved is not None and (not isinstance(saved, dict) or saved.get("version") != _STORAGE_VERSION
                                  or not isinstance(saved.get("data"), dict)):
            raise HomeAssistantError("Unsupported BLE reception history format")
        self._collector = History(self._config["watches"], self._config["receivers"],
                                  now=time(), monotonic=monotonic(), saved=saved["data"] if saved else None,
                                  retention_days=self._config["retention_days"],
                                  untracked_people=self._config["untracked_people"])
        self._publish(time())
        self.async_on_remove(async_track_time_interval(
            self.hass, self._poll, timedelta(seconds=POLL_SECONDS), cancel_on_shutdown=True,
        ))
        self.async_on_remove(self.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, self._stop))

    async def _poll(self, _now):
        if self._lock.locked() or self._stopping:
            return
        async with self._lock:
            watch_data = None
            coordinator = _bermuda_coordinator(self.hass)
            reader = getattr(coordinator, "service_dump_devices", None)
            private_sources = getattr(coordinator, "pb_state_sources", {})
            watches = resolve_watches(self._config["watches"], private_sources)
            addresses = " ".join(address for watch in watches.values() for address in watch["selectors"])
            if callable(reader):
                if addresses:
                    watch_data = await self._read(reader, addresses)
                else:
                    # Bermuda treats an empty selector as a request for every known device.
                    watch_data = {}
            now, clock = time(), monotonic()
            online = {
                scanner.source.casefold() for scanner in async_current_scanners(self.hass)
                if scanner.scanning and scanner.time_since_last_detection() <= _SCANNER_STALE_AFTER
            }
            snapshot = parse_dump(watch_data, watches, self._config["receivers"])
            self._collector.record(snapshot, online, now=now, monotonic=clock)
            if self._last_publish != int(now // 60) and await self._save(now, clock):
                self._publish(now)

    async def _read(self, reader, addresses):
        # Use the in-process handler to keep device selectors out of HA service events.
        request = ServiceCall(
            self.hass, "bermuda", "dump_devices",
            {"addresses": addresses, "configured_devices": False, "redact": False},
            return_response=True,
        )
        try:
            async with asyncio.timeout(5):
                return await reader(request)
        except Exception:  # Bermuda diagnostics may raise errors that contain a private selector.
            _LOGGER.debug("A Bermuda receiver history poll failed")
            return None

    async def _save(self, now, clock):
        try:
            await self.hass.async_add_executor_job(_write_checkpoint, self._path, self._collector.checkpoint(now, clock))
        except (HomeAssistantError, OSError, SerializationError):
            _LOGGER.error("Could not save the BLE reception history")
            return False
        return True

    def _publish(self, now):
        report = self._collector.report(now)
        self._last_publish = int(now // 60)
        self._attr_native_value = "ready" if report["window_start"] < report["window_end"] else "collecting"
        self._attr_extra_state_attributes = {"component": "ble-reception", **report}
        if self.hass.states.get(self.entity_id) is not None:
            self.async_write_ha_state()

    async def async_will_remove_from_hass(self):
        await self._stop(None)

    async def _stop(self, _event):
        self._stopping = True
        async with self._lock:
            if not self._flushed and self._collector is not None:
                self._flushed = await self._save(time(), monotonic())
