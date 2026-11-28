"""knob_encoder: the Guition knob's two detent switches, counted in a GPIO interrupt.

The knob is not a quadrature encoder: each detent is one active (low) pulse on one line, one line
clockwise, the other anticlockwise, 4 ms long on a fast turn and up to 80 ms on a slow one. The end
of a pulse makes the other line glitch for microseconds. A gpio binary_sensor samples the lines in
the main loop, so a loop blocked by an LVGL redraw misses the short pulses of a fast turn. Here the
interrupt times every pulse, a pulse of at least `min_pulse` is a step, and loop() hands the steps
on, however late it runs.
"""

from esphome import automation, pins
import esphome.codegen as cg
import esphome.config_validation as cv
from esphome.const import CONF_ID, CONF_TRIGGER_ID, PLATFORM_ESP32

CODEOWNERS = ["@zerostorypoints"]

CONF_CW_PIN = "cw_pin"
CONF_CCW_PIN = "ccw_pin"
CONF_MIN_PULSE = "min_pulse"
CONF_ON_STEP = "on_step"
CONF_TRACE = "trace"

knob_encoder_ns = cg.esphome_ns.namespace("knob_encoder")
KnobEncoder = knob_encoder_ns.class_("KnobEncoder", cg.Component)
StepTrigger = knob_encoder_ns.class_("StepTrigger", automation.Trigger.template(cg.int_))

CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(KnobEncoder),
            # Active low with a pull-up: give the pins `inverted: true`, so "active" is the pulse.
            cv.Required(CONF_CW_PIN): pins.internal_gpio_input_pin_schema,
            cv.Required(CONF_CCW_PIN): pins.internal_gpio_input_pin_schema,
            # The shortest active pulse that is a step. Measured: steps 3.9-80 ms, glitches under
            # 30 us; 1 ms sits between them with margin on both sides.
            cv.Optional(CONF_MIN_PULSE, default="1ms"): cv.All(
                cv.positive_time_period_microseconds,
                cv.Range(min=cv.TimePeriod(microseconds=100), max=cv.TimePeriod(milliseconds=3)),
            ),
            # Log every raw edge of both lines, grouped by burst, with the pulse lengths: for
            # reading the switches' waveform on a unit. Costs log time; off in a normal build.
            cv.Optional(CONF_TRACE, default=False): cv.boolean,
            # One call per step, `delta` +1 (cw_pin) or -1 (ccw_pin).
            cv.Optional(CONF_ON_STEP): automation.validate_automation(
                {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(StepTrigger)}
            ),
        }
    ).extend(cv.COMPONENT_SCHEMA),
    cv.only_on([PLATFORM_ESP32]),
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    cg.add(var.set_cw_pin(await cg.gpio_pin_expression(config[CONF_CW_PIN])))
    cg.add(var.set_ccw_pin(await cg.gpio_pin_expression(config[CONF_CCW_PIN])))
    cg.add(var.set_trace(config[CONF_TRACE]))
    if config[CONF_TRACE]:
        # The trace code is compiled out otherwise: its ISR branch would sit in IRAM for nothing.
        cg.add_define("KNOB_ENCODER_TRACE")
    cg.add(var.set_min_pulse_us(config[CONF_MIN_PULSE].total_microseconds))
    for conf in config.get(CONF_ON_STEP, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID], var)
        await automation.build_automation(trigger, [(cg.int_, "delta")], conf)
