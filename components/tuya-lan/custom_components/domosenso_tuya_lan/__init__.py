"""Receive paired climate reports from local Wi-Fi sensors."""

from ipaddress import IPv4Address
import logging

import voluptuous as vol
from homeassistant.helpers import config_validation as cv, discovery, entity_registry as er
from homeassistant.util.network import is_private

DOMAIN = "domosenso_tuya_lan"
FIELDS = ("temperature", "humidity")
_LOGGER = logging.getLogger(__name__)


def _host(value):
    address = IPv4Address(str(value))
    if not is_private(address):
        raise vol.Invalid("A private IPv4 address is required")
    return str(address)


def _devices(entries):
    for field in ("host", "device_id", "local_key"):
        if len({v[field] for v in entries.values()}) != len(entries):
            raise vol.Invalid("Duplicate device configuration")
    return entries


_DEVICE = vol.Schema({
    vol.Required("device_id"): vol.All(str, vol.Match(r"^[A-Za-z0-9_-]{1,64}$")),
    vol.Required("local_key"): vol.All(str, vol.Match(r"^[ -~]{16}\Z")),
    vol.Required("host"): _host,
})
CONFIG_SCHEMA = vol.Schema({
    vol.Optional(DOMAIN): vol.Schema({
        vol.Required("devices"): vol.All({cv.slug: _DEVICE}, vol.Length(min=1, max=8), _devices),
        vol.Optional("expire_minutes", default=90): vol.All(vol.Coerce(int), vol.Range(min=1, max=360)),
    }),
}, extra=vol.ALLOW_EXTRA)


def object_id(slug, field):
    return f"tuya_lan_{slug}_{field}"


async def async_setup(hass, config):
    if DOMAIN not in config:
        return True
    registry = er.async_get(hass)
    for slug in config[DOMAIN]["devices"]:
        for field in FIELDS:
            uid = object_id(slug, field)
            expected = f"sensor.{uid}"
            existing = registry.async_get(expected)
            owned = registry.async_get_entity_id("sensor", DOMAIN, uid)
            if (existing and owned != expected) or (owned and owned != expected) or hass.states.get(expected):
                _LOGGER.error("Resolve entity ID conflict for %s before starting reception", expected)
                return False
    hass.data[DOMAIN] = config[DOMAIN]
    await discovery.async_load_platform(hass, "sensor", DOMAIN, {}, config)
    return True
