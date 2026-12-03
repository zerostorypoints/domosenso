"""Opt-in receiver history for the DomoSenso floor plan."""

import logging
import re

import voluptuous as vol
from homeassistant.helpers import config_validation as cv, discovery, entity_registry as er

from .history import MAC_ADDRESS

DOMAIN = "domosenso_ble_reception"
ENTITY_ID = "sensor.floorplan_ble_reception"
UNIQUE_ID = "floorplan_ble_reception"
_LOGGER = logging.getLogger(__name__)


def _selector(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_.:-]{1,128}", value):
        raise vol.Invalid("Expected one Bermuda selector without spaces")
    return value.casefold()


def _watch_selector(value):
    selector = _selector(value)
    if not (MAC_ADDRESS.fullmatch(selector) or re.fullmatch(r"device_tracker\.[a-z0-9_]+", selector)):
        raise vol.Invalid("Use a Bluetooth address or a Private BLE Device tracker")
    return selector


def _label(value):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= 80:
        raise vol.Invalid("Expected a non-empty display label up to 80 characters")
    return value.strip()


def _colour(value):
    if not isinstance(value, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        raise vol.Invalid("Use a six-digit hex colour such as #347aca")
    return value.lower()


def _validate_config(config):
    selectors = [item for device in config["watches"].values() for item in device["selectors"]]
    if len(selectors) != len(set(selectors)):
        raise vol.Invalid("Each Bermuda selector must belong to exactly one configured watch")
    roster = config["untracked_people"]
    if config["watches"].keys() & roster.keys():
        raise vol.Invalid("Tracked and untracked participant IDs must be distinct")
    if len(config["watches"]) + len(roster) > 16:
        raise vol.Invalid("Use up to 16 people on the household map")
    return config


_WATCH = vol.Schema({
    vol.Required("label"): _label,
    vol.Required("selectors"): vol.All(cv.ensure_list, [_watch_selector], vol.Length(min=1, max=4)),
    vol.Optional("provisional", default=False): cv.boolean,
    vol.Optional("colour"): _colour,
})
CONFIG_SCHEMA = vol.Schema({
    vol.Optional(DOMAIN): vol.All(vol.Schema({
        vol.Required("watches"): vol.All({cv.slug: _WATCH}, vol.Length(min=1, max=16)),
        vol.Optional("untracked_people", default=dict): {
            cv.slug: {vol.Required("label"): _label, vol.Optional("colour"): _colour},
        },
        vol.Required("receivers"): vol.All({_selector: cv.slug}, vol.Length(min=1, max=64)),
        vol.Optional("retention_days", default=14): vol.All(vol.Coerce(int), vol.Range(min=1, max=30)),
    }), _validate_config),
}, extra=vol.ALLOW_EXTRA)


async def async_setup(hass, config):
    """Load a single sensor, leaving any previous provider in place for a manual migration."""
    if DOMAIN not in config:
        return True
    registry = er.async_get(hass)
    previous = registry.async_get(ENTITY_ID)
    owned = registry.async_get_entity_id("sensor", DOMAIN, UNIQUE_ID)
    if (hass.states.get(ENTITY_ID) is not None
        or (previous is not None and previous.platform != DOMAIN)
        or (owned is not None and owned != ENTITY_ID)):
        _LOGGER.error("Free the entity ID %s before enabling BLE reception", ENTITY_ID)
        return False

    hass.data[DOMAIN] = config[DOMAIN]
    await discovery.async_load_platform(hass, "sensor", DOMAIN, {}, config)
    return True
