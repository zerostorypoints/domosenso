"""knob_ui: the knob's screen, ring and protocol v2 state (SPEC-059, the sofa remote).

The firmware knows kinds of view, not the home: Home Assistant's domosenso_knob integration sends
the model (the knob's room, its apps, shortcuts, Home's rooms, strings), the values of the view in
focus and the settings as
JSON through the API actions in protocol.yaml, which hand them to this component. It draws the
views with LVGL on the screen of the `lvgl:` block, turns the knob's steps and the touches into
local changes first and reports them through `on_input` (protocol.yaml fires the
`esphome.knob_input` event from it). `on_haptic` asks for a DRV2605 effect.

Built in C++ rather than LVGL YAML because the launcher's ring, Home's subpages and the wheels
(shortcuts, inputs, scenes) take their length from the model.
"""

from esphome import automation
import esphome.codegen as cg
from esphome.components import font, light, sensor
from esphome.components.ota import request_ota_state_listeners
import esphome.config_validation as cv
from esphome.const import CONF_ID, CONF_TRIGGER_ID

CODEOWNERS = ["@zerostorypoints"]
DEPENDENCIES = ["lvgl", "api", "font", "light", "sensor"]
AUTO_LOAD = ["json"]

CONF_BACKLIGHT = "backlight"
CONF_BATTERY = "battery"
CONF_FONT_SMALL = "font_small"
CONF_FONT_MEDIUM = "font_medium"
CONF_FONT_LARGE = "font_large"
CONF_FONT_ICONS = "font_icons"
CONF_ON_INPUT = "on_input"
CONF_ON_HAPTIC = "on_haptic"
CONF_ON_POWER_DOWN = "on_power_down"
CONF_ON_PANEL = "on_panel"
CONF_RING = "ring"

knob_ui_ns = cg.esphome_ns.namespace("knob_ui")
KnobUI = knob_ui_ns.class_("KnobUI", cg.Component)
InputTrigger = knob_ui_ns.class_(
    "InputTrigger",
    automation.Trigger.template(cg.std_string, cg.std_string, cg.std_string, cg.std_string, cg.int_),
)
HapticTrigger = knob_ui_ns.class_("HapticTrigger", automation.Trigger.template(cg.int_))
PowerDownTrigger = knob_ui_ns.class_("PowerDownTrigger", automation.Trigger.template())
PanelTrigger = knob_ui_ns.class_("PanelTrigger", automation.Trigger.template(cg.bool_))

CONFIG_SCHEMA = cv.Schema(
    {
        cv.GenerateID(): cv.declare_id(KnobUI),
        cv.Required(CONF_BACKLIGHT): cv.use_id(light.LightState),
        cv.Required(CONF_BATTERY): cv.use_id(sensor.Sensor),
        # The esp32_rmt_led_strip ring: its RMT channel holds a no-light-sleep lock while enabled, so
        # knob_ui disables it for a light sleep.
        cv.Optional(CONF_RING): cv.use_id(light.LightState),
        # Text fonts (they carry the strings' glyphs, Polish and German included); the large one
        # is for numbers only.
        cv.Required(CONF_FONT_SMALL): cv.use_id(font.Font),
        cv.Required(CONF_FONT_MEDIUM): cv.use_id(font.Font),
        cv.Required(CONF_FONT_LARGE): cv.use_id(font.Font),
        # The launcher's app icons: the MDI subset of components/knob/icons.yaml.
        cv.Required(CONF_FONT_ICONS): cv.use_id(font.Font),
        # area, view, kind, target, value: one call per event of the protocol, only while online.
        cv.Optional(CONF_ON_INPUT): automation.validate_automation(
            {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(InputTrigger)}
        ),
        # effect: a DRV2605 library effect number.
        cv.Optional(CONF_ON_HAPTIC): automation.validate_automation(
            {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(HapticTrigger)}
        ),
        # The battery is empty (and not charging): the screen said "Connect the charger"; this
        # powers the knob down (deep sleep, ui.yaml).
        cv.Optional(CONF_ON_POWER_DOWN): automation.validate_automation(
            {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(PowerDownTrigger)}
        ),
        # asleep: the screen went off (true: the display to sleep) or comes back (false: awake
        # again before the backlight goes on).
        cv.Optional(CONF_ON_PANEL): automation.validate_automation(
            {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(PanelTrigger)}
        ),
    }
).extend(cv.COMPONENT_SCHEMA)


async def to_code(config):
    # Wi-Fi is never switched off during an OTA (knob_ui listens to the OTA state).
    request_ota_state_listeners()
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    cg.add(var.set_backlight(await cg.get_variable(config[CONF_BACKLIGHT])))
    cg.add(var.set_battery(await cg.get_variable(config[CONF_BATTERY])))
    if CONF_RING in config:
        cg.add_define("KNOB_UI_RMT_RING")
        cg.add(var.set_ring(await cg.get_variable(config[CONF_RING])))
    cg.add(
        var.set_fonts(
            await cg.get_variable(config[CONF_FONT_SMALL]),
            await cg.get_variable(config[CONF_FONT_MEDIUM]),
            await cg.get_variable(config[CONF_FONT_LARGE]),
            await cg.get_variable(config[CONF_FONT_ICONS]),
        )
    )
    for conf in config.get(CONF_ON_INPUT, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID], var)
        await automation.build_automation(
            trigger,
            [
                (cg.std_string, "area"),
                (cg.std_string, "view"),
                (cg.std_string, "kind"),
                (cg.std_string, "target"),
                (cg.int_, "value"),
            ],
            conf,
        )
    for conf in config.get(CONF_ON_HAPTIC, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID], var)
        await automation.build_automation(trigger, [(cg.int_, "effect")], conf)
    for conf in config.get(CONF_ON_POWER_DOWN, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID], var)
        await automation.build_automation(trigger, [], conf)
    for conf in config.get(CONF_ON_PANEL, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID], var)
        await automation.build_automation(trigger, [(cg.bool_, "asleep")], conf)
