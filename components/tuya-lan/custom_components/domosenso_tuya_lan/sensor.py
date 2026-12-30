"""Two HA entities share one short-lived local session per wake."""

from contextlib import suppress
from datetime import datetime, timezone
import socket
from threading import Event
from time import monotonic

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.const import EVENT_HOMEASSISTANT_STOP, PERCENTAGE, UnitOfTemperature
from homeassistant.core import callback
from homeassistant.helpers.event import async_call_later

from . import DOMAIN, FIELDS, object_id
from .receiver import Pair, read_report, watch

try:
    from ._vendor import tinytuya
except ModuleNotFoundError as exc:
    if exc.name != f"{__package__}._vendor":
        raise
    import tinytuya


async def async_setup_platform(hass, config, async_add_entities, discovery_info=None):
    if discovery_info is None:
        return
    settings = hass.data[DOMAIN]
    entities = []
    for slug, device in settings["devices"].items():
        receiver = Receiver(hass, device, settings["expire_minutes"] * 60)
        entities.extend(Reading(receiver, slug, i) for i in range(len(FIELDS)))
    async_add_entities(entities)


class ReportDevice(tinytuya.Device):
    def __init__(self, target):
        super().__init__(
            target["device_id"], target["host"], target["local_key"],
            version=3.4, persist=True, connection_timeout=1.35,
            connection_retry_limit=1, send_retry_limit=0,
        )
        self.disabledetect = True
        self.interrupted = Event()

    def interrupt(self):
        self.interrupted.set()
        # Wake the worker but let it close its own socket. Closing here can
        # leave a concurrent poll asleep until the socket timeout on macOS.
        sock = self.socket
        if sock is not None:
            with suppress(OSError):
                sock.shutdown(socket.SHUT_RDWR)

    def _get_socket(self, renew):
        # Do not let a library retry reconnect an interrupted session.
        return not self.interrupted.is_set() and super()._get_socket(renew)

    def _receive(self):
        if self.interrupted.is_set():
            raise ConnectionAbortedError
        frame = super()._receive()
        # TinyTuya 1.22.0 reports the 3.4 HMAC result here, before decoding
        # either a negotiation frame or a report into a plain dictionary.
        if getattr(frame, "crc_good", None) is not True:
            self.interrupt()
            raise ConnectionAbortedError
        return frame


class Receiver:
    def __init__(self, hass, device, lifetime):
        self.hass = hass
        self.device = device
        self.pair = Pair(lifetime)
        self.received = None
        self.listeners = set()
        self.task = self.cancel_timer = self.unsubscribe = None

    async def read(self):
        return await read_report(self.hass.async_add_executor_job, ReportDevice(self.device))

    @callback
    def notify(self, _now=None):
        for listener in tuple(self.listeners):
            listener()

    @callback
    def publish(self, values):
        self.pair.update(values, monotonic())
        self.received = datetime.now(timezone.utc).isoformat()
        if self.cancel_timer:
            self.cancel_timer()
        self.cancel_timer = async_call_later(self.hass, self.pair.lifetime + 1, self.notify)
        self.notify()

    @callback
    def stop(self, event=None):
        if self.task:
            self.task.cancel()
            self.task = None
        if self.cancel_timer:
            self.cancel_timer()
            self.cancel_timer = None
        if self.unsubscribe:
            if event is None:
                self.unsubscribe()
            self.unsubscribe = None

    @callback
    def subscribe(self, listener):
        self.listeners.add(listener)
        if self.task is None:
            self.unsubscribe = self.hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STOP, self.stop)
            self.task = self.hass.async_create_background_task(
                watch(self.read, self.publish), "Local Tuya climate receiver"
            )

        @callback
        def remove():
            self.listeners.discard(listener)
            if not self.listeners:
                self.stop()

        return remove


class Reading(SensorEntity):
    _attr_should_poll = False
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, receiver, slug, index):
        self.receiver = receiver
        self.index = index
        self._attr_unique_id = object_id(slug, FIELDS[index])
        self.entity_id = f"sensor.{self._attr_unique_id}"
        self._attr_name = self._attr_unique_id.replace("_", " ").capitalize()
        self._attr_device_class = (SensorDeviceClass.TEMPERATURE, SensorDeviceClass.HUMIDITY)[index]
        self._attr_native_unit_of_measurement = (UnitOfTemperature.CELSIUS, PERCENTAGE)[index]

    async def async_added_to_hass(self):
        self.async_on_remove(self.receiver.subscribe(self.async_write_ha_state))

    @property
    def available(self):
        return self.receiver.pair.current(monotonic()) is not None

    @property
    def native_value(self):
        values = self.receiver.pair.current(monotonic())
        return values[self.index] if values is not None else None

    @property
    def extra_state_attributes(self):
        return {"component": "tuya-lan", "last_sample": self.receiver.received}
