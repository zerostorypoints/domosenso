"""ble_hid_knob: a BLE HID volume knob on an ESPHome ble_client (SPEC-097).

The node subscribes to the knob's HID input reports, feeds the consumer usages to KnobLogic
(knob_logic.h) and fires on_action with the action's name and level.
"""
import esphome.codegen as cg
import esphome.config_validation as cv
from esphome import automation
from esphome.components import ble_client, binary_sensor, sensor
from esphome.const import CONF_ID, CONF_TRIGGER_ID

DEPENDENCIES = ["ble_client"]
AUTO_LOAD = ["binary_sensor", "sensor"]

CONF_CONNECTED = "connected"
CONF_ON_ACTION = "on_action"
CONF_LINK_INTERVAL = "link_interval"

ns = cg.esphome_ns.namespace("ble_hid_knob")
BleHidKnob = ns.class_("BleHidKnob", cg.Component, ble_client.BLEClientNode)
KnobActionTrigger = ns.class_(
    "KnobActionTrigger", automation.Trigger.template(cg.std_string, cg.float_)
)

CONFIG_SCHEMA = (
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(BleHidKnob),
            cv.Optional(CONF_CONNECTED): binary_sensor.binary_sensor_schema(
                device_class="connectivity",
                icon="mdi:knob",
            ),
            cv.Optional(CONF_LINK_INTERVAL): sensor.sensor_schema(
                unit_of_measurement="ms",
                icon="mdi:timer-sand",
                accuracy_decimals=2,
                entity_category="diagnostic",
            ),
            cv.Optional(CONF_ON_ACTION): automation.validate_automation(
                {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(KnobActionTrigger)}
            ),
        }
    )
    .extend(cv.COMPONENT_SCHEMA)
    .extend(ble_client.BLE_CLIENT_SCHEMA)
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    await ble_client.register_ble_node(var, config)
    if CONF_CONNECTED in config:
        sens = await binary_sensor.new_binary_sensor(config[CONF_CONNECTED])
        cg.add(var.set_connected_sensor(sens))
    if CONF_LINK_INTERVAL in config:
        sens = await sensor.new_sensor(config[CONF_LINK_INTERVAL])
        cg.add(var.set_link_interval_sensor(sens))
    for conf in config.get(CONF_ON_ACTION, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID])
        cg.add(var.add_on_action_trigger(trigger))
        await automation.build_automation(
            trigger, [(cg.std_string, "action"), (cg.float_, "level")], conf
        )
