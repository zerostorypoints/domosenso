"""bar_ui: the music bar's screen and protocol v1 state (SPEC-063).

The firmware knows the bar's layout, not the home: Home Assistant's domosenso_frame integration
sends the model (strings, the HiFiSync system and room), the values (the player, readings,
listeners, the last played track) and the settings as JSON through the API actions in
protocol.yaml, which hand them to this component; `set_screen` sets on, dim or off (a touch wakes
a dimmed or dark screen for wake_s). It draws with LVGL on the screen of the `lvgl:` block: the
left half is now playing (now_playing.cpp), the right half the System and Room rotation
(rotation.cpp, room.cpp). Touch (input.cpp) reaches Home Assistant through `on_input`
(protocol.yaml fires `esphome.bar_input` from it).

Built in C++ rather than LVGL YAML because the title's size follows its length, the progress moves
on its own and the right half takes its pages from the model.
"""

from esphome import automation
import esphome.codegen as cg
from esphome.components import font, light, time
from esphome.components.online_image.image import OnlineImage
import esphome.config_validation as cv
from esphome.const import CONF_ID, CONF_TIME_ID, CONF_TRIGGER_ID

CODEOWNERS = ["@zerostorypoints"]
DEPENDENCIES = ["lvgl", "api", "font", "light", "time", "image"]
AUTO_LOAD = ["json"]

CONF_BACKLIGHT = "backlight"
CONF_COVER = "cover"
CONF_HA_URL = "ha_url"
CONF_FONT_TITLE = "font_title"
CONF_FONT_ARTIST = "font_artist"
CONF_FONT_ALBUM = "font_album"
CONF_FONT_SMALL = "font_small"
CONF_FONT_GLYPH = "font_glyph"
CONF_FONT_LABEL = "font_label"
CONF_FONT_SERIF = "font_serif"
CONF_ON_INPUT = "on_input"

bar_ui_ns = cg.esphome_ns.namespace("bar_ui")
BarUI = bar_ui_ns.class_("BarUI", cg.Component)
InputTrigger = bar_ui_ns.class_(
    "InputTrigger",
    automation.Trigger.template(cg.std_string, cg.std_string, cg.int_),
)


def _ha_url(value):
    value = cv.string_strict(value)
    if value and not value.startswith(("http://", "https://")):
        raise cv.Invalid("ha_url starts with http:// or https://, or is empty")
    return value


CONFIG_SCHEMA = cv.Schema(
    {
        cv.GenerateID(): cv.declare_id(BarUI),
        cv.Required(CONF_BACKLIGHT): cv.use_id(light.LightState),
        # The bar's clock (Home Assistant's time): the progress counts from the values' `updated`.
        cv.Required(CONF_TIME_ID): cv.use_id(time.RealTimeClock),
        # The cover, fetched with online_image (its size is the cover's box, 432x432).
        cv.Required(CONF_COVER): cv.use_id(OnlineImage),
        # Where an HA-relative cover (/api/media_player_proxy/...) is fetched from; empty: the API
        # client's address on port 8123.
        cv.Optional(CONF_HA_URL, default=""): _ha_url,
        # The title's sizes, largest first: the largest that fits one line is used, the last one
        # ends in "…".
        cv.Required(CONF_FONT_TITLE): cv.All(cv.ensure_list(cv.use_id(font.Font)), cv.Length(min=4, max=4)),
        cv.Required(CONF_FONT_ARTIST): cv.use_id(font.Font),
        # The album line and the volume (with the service and volume glyphs).
        cv.Required(CONF_FONT_ALBUM): cv.use_id(font.Font),
        # The times, the state and the meta line (with the source glyphs).
        cv.Required(CONF_FONT_SMALL): cv.use_id(font.Font),
        # The cover's placeholder glyph.
        cv.Required(CONF_FONT_GLYPH): cv.use_id(font.Font),
        # The right half: the eyebrow, the readings' labels and the footer.
        cv.Required(CONF_FONT_LABEL): cv.use_id(font.Font),
        # The right half's heading (HiFiSync's serif).
        cv.Required(CONF_FONT_SERIF): cv.use_id(font.Font),
        # kind, target, value: one call per event of the protocol, only while online.
        cv.Optional(CONF_ON_INPUT): automation.validate_automation(
            {cv.GenerateID(CONF_TRIGGER_ID): cv.declare_id(InputTrigger)}
        ),
    }
).extend(cv.COMPONENT_SCHEMA)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    cg.add(var.set_backlight(await cg.get_variable(config[CONF_BACKLIGHT])))
    cg.add(var.set_clock(await cg.get_variable(config[CONF_TIME_ID])))
    cg.add(var.set_cover(await cg.get_variable(config[CONF_COVER])))
    cg.add(var.set_ha_url(config[CONF_HA_URL]))
    titles = [await cg.get_variable(f) for f in config[CONF_FONT_TITLE]]
    cg.add(
        var.set_fonts(
            *titles,
            await cg.get_variable(config[CONF_FONT_ARTIST]),
            await cg.get_variable(config[CONF_FONT_ALBUM]),
            await cg.get_variable(config[CONF_FONT_SMALL]),
            await cg.get_variable(config[CONF_FONT_GLYPH]),
        )
    )
    cg.add(
        var.set_right_fonts(
            await cg.get_variable(config[CONF_FONT_LABEL]),
            await cg.get_variable(config[CONF_FONT_SERIF]),
        )
    )
    for conf in config.get(CONF_ON_INPUT, []):
        trigger = cg.new_Pvariable(conf[CONF_TRIGGER_ID], var)
        await automation.build_automation(
            trigger,
            [(cg.std_string, "kind"), (cg.std_string, "target"), (cg.int_, "value")],
            conf,
        )
