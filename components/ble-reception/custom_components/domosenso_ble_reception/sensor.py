"""Poll scoped Bermuda histories and publish completed minute aggregates."""

import asyncio
from datetime import timedelta
import logging
from time import monotonic, time

from homeassistant.components.bluetooth import async_current_scanners
from homeassistant.components.sensor import SensorEntity
from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import async_track_time_interval
from homeassistant.helpers.storage import Store

from . import DOMAIN, ENTITY_ID, UNIQUE_ID
from .history import History, POLL_SECONDS, parse_dump

_LOGGER = logging.getLogger(__name__)
_SCANNER_STALE_AFTER = 90
_STORAGE_VERSION = 1


def _bermuda_reader(hass):
    """Resolve the diagnostic handler from the pinned Bermuda runtime layout."""
    entries = hass.config_entries.async_loaded_entries("bermuda")
    if len(entries) != 1:
        return None
    runtime = getattr(entries[0], "runtime_data", None)
    return getattr(getattr(runtime, "coordinator", None), "service_dump_devices", None)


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
        self._addresses = " ".join(selector for device in config["watches"].values() for selector in device["selectors"])
        self._collector = None
        self._store = None
        self._last_publish = None
        self._lock = asyncio.Lock()
        self._stopping = False

    async def async_added_to_hass(self):
        self._store = Store(self.hass, _STORAGE_VERSION, DOMAIN, private=True, atomic_writes=True,
                            serialize_in_event_loop=False)
        saved = await self._store.async_load()
        self._collector = History(self._config["watches"], self._config["receivers"],
                                  now=time(), monotonic=monotonic(), saved=saved,
                                  retention_days=self._config["retention_days"])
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
            reader = _bermuda_reader(self.hass)
            if callable(reader):
                # Calling the handler in-process keeps device selectors out of HA's service event.
                request = ServiceCall(
                    self.hass, "bermuda", "dump_devices",
                    {"addresses": self._addresses, "configured_devices": False, "redact": False},
                    return_response=True,
                )
                try:
                    async with asyncio.timeout(5):
                        watch_data = await reader(request)
                except Exception:  # Bermuda diagnostics may fail with provider-specific errors.
                    # Provider exceptions can contain selectors; only publish the coverage gap.
                    _LOGGER.debug("A Bermuda receiver history poll failed")
            now, clock = time(), monotonic()
            online = {
                scanner.source.casefold() for scanner in async_current_scanners(self.hass)
                if scanner.scanning and scanner.time_since_last_detection() <= _SCANNER_STALE_AFTER
            }
            snapshot = parse_dump(watch_data, self._config["watches"], self._config["receivers"])
            self._collector.record(snapshot, online, now=now, monotonic=clock)
            if self._last_publish != int(now // 60) and await self._save(now, clock):
                self._publish(now)

    async def _save(self, now, clock):
        try:
            await self._store.async_save(self._collector.checkpoint(now, clock))
        except (HomeAssistantError, OSError):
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

    async def _stop(self, _event):
        self._stopping = True
        async with self._lock:
            await self._save(time(), monotonic())
