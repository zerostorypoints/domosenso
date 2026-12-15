"""Records each Wi-Fi outage in RTC memory that a software restart keeps (disconnect reasons, scans,
how it ended) and publishes the newest finished one once the board is back."""
import esphome.codegen as cg
from esphome.components import sensor, text_sensor
import esphome.config_validation as cv
from esphome.const import (
    CONF_ID,
    ENTITY_CATEGORY_DIAGNOSTIC,
    PLATFORM_ESP32,
    STATE_CLASS_TOTAL_INCREASING,
)

DEPENDENCIES = ["wifi"]
AUTO_LOAD = ["sensor", "text_sensor"]

CONF_LAST_OUTAGE = "last_outage"
CONF_DISCONNECTS = "disconnects"
CONF_RESTARTS = "restarts"

wifi_outage_ns = cg.global_ns.namespace("esphome").namespace("wifi_outage")
WifiOutageComponent = wifi_outage_ns.class_("WifiOutageComponent", cg.Component)

CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(WifiOutageComponent),
            cv.Optional(CONF_LAST_OUTAGE): text_sensor.text_sensor_schema(
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC, icon="mdi:wifi-alert"
            ),
            # disconnect events and outages only a restart ended, since power-on
            cv.Optional(CONF_DISCONNECTS): sensor.sensor_schema(
                accuracy_decimals=0,
                state_class=STATE_CLASS_TOTAL_INCREASING,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
                icon="mdi:wifi-off",
            ),
            cv.Optional(CONF_RESTARTS): sensor.sensor_schema(
                accuracy_decimals=0,
                state_class=STATE_CLASS_TOTAL_INCREASING,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
                icon="mdi:restart-alert",
            ),
        }
    ).extend(cv.COMPONENT_SCHEMA),
    cv.only_on([PLATFORM_ESP32]),
    cv.only_with_framework("esp-idf"),
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    if CONF_LAST_OUTAGE in config:
        cg.add(var.set_last_outage_sensor(await text_sensor.new_text_sensor(config[CONF_LAST_OUTAGE])))
    if CONF_DISCONNECTS in config:
        cg.add(var.set_disconnects_sensor(await sensor.new_sensor(config[CONF_DISCONNECTS])))
    if CONF_RESTARTS in config:
        cg.add(var.set_restarts_sensor(await sensor.new_sensor(config[CONF_RESTARTS])))
