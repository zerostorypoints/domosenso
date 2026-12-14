"""live_gateway: ESP-NOW in, binary USB records out (SPEC-084 section 3).

Per board in `boards` (name and MAC) two diagnostics, `<name> live frames` (/s) and `<name> live
RSSI` (dBm); for the gateway `Live channel`, `Live BSSID` and `Live drops`.
"""
import esphome.codegen as cg
from esphome.components import esp32, sensor, text_sensor
import esphome.config_validation as cv
from esphome.const import (
    CONF_ID,
    CONF_NAME,
    DEVICE_CLASS_SIGNAL_STRENGTH,
    ENTITY_CATEGORY_DIAGNOSTIC,
    PLATFORM_ESP32,
    STATE_CLASS_MEASUREMENT,
    STATE_CLASS_TOTAL_INCREASING,
    UNIT_DECIBEL_MILLIWATT,
)

CODEOWNERS = []
DEPENDENCIES = ["wifi"]
AUTO_LOAD = ["sensor", "text_sensor"]

CONF_BOARDS = "boards"
CONF_MAC = "mac"
CONF_FRAMES = "frames"
CONF_RSSI = "rssi"
CONF_CHANNEL = "channel"
CONF_BSSID = "bssid"
CONF_DROPS = "drops"

live_gateway_ns = cg.esphome_ns.namespace("live_gateway")
LiveGateway = live_gateway_ns.class_("LiveGateway", cg.Component)

FRAMES_SCHEMA = sensor.sensor_schema(
    unit_of_measurement="/s",
    accuracy_decimals=1,
    state_class=STATE_CLASS_MEASUREMENT,
    entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
    icon="mdi:access-point-network",
)
RSSI_SCHEMA = sensor.sensor_schema(
    unit_of_measurement=UNIT_DECIBEL_MILLIWATT,
    accuracy_decimals=0,
    device_class=DEVICE_CLASS_SIGNAL_STRENGTH,
    state_class=STATE_CLASS_MEASUREMENT,
    entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
)

BOARD_SCHEMA = cv.Schema(
    {
        cv.Required(CONF_NAME): cv.string_strict,
        cv.Required(CONF_MAC): cv.mac_address,
        cv.Optional(CONF_FRAMES): FRAMES_SCHEMA,
        cv.Optional(CONF_RSSI): RSSI_SCHEMA,
    }
)


def _board_sensors(board):
    """Names each board's two sensors from its name before the schema declares their ids."""
    if isinstance(board, dict) and isinstance(board.get(CONF_NAME), str):
        board = dict(board)
        board.setdefault(CONF_FRAMES, {CONF_NAME: f"{board[CONF_NAME]} live frames"})
        board.setdefault(CONF_RSSI, {CONF_NAME: f"{board[CONF_NAME]} live RSSI"})
    return board


def _unique_macs(boards):
    seen = set()
    for board in boards:
        mac = str(board[CONF_MAC])
        if mac in seen:
            raise cv.Invalid(f"board MAC {mac} listed twice")
        seen.add(mac)
    return boards


CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(LiveGateway),
            cv.Optional(CONF_BOARDS, default=[]): cv.All(
                cv.ensure_list(cv.All(_board_sensors, BOARD_SCHEMA)), _unique_macs
            ),
            cv.Optional(CONF_CHANNEL, default={CONF_NAME: "Live channel"}): sensor.sensor_schema(
                accuracy_decimals=0,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
                icon="mdi:wifi",
            ),
            cv.Optional(CONF_BSSID, default={CONF_NAME: "Live BSSID"}): text_sensor.text_sensor_schema(
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
                icon="mdi:wifi",
            ),
            cv.Optional(CONF_DROPS, default={CONF_NAME: "Live drops"}): sensor.sensor_schema(
                accuracy_decimals=0,
                state_class=STATE_CLASS_TOTAL_INCREASING,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
                icon="mdi:package-variant-remove",
            ),
        }
    ).extend(cv.COMPONENT_SCHEMA),
    cv.only_on([PLATFORM_ESP32]),
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)
    # The records go out through the USB-Serial-JTAG driver; keep it in the build.
    esp32.include_builtin_idf_component("esp_driver_usb_serial_jtag")
    for board in config[CONF_BOARDS]:
        frames = await sensor.new_sensor(board[CONF_FRAMES])
        rssi = await sensor.new_sensor(board[CONF_RSSI])
        mac = cg.RawExpression(
            "std::array<uint8_t, 6>{" + ", ".join(f"0x{p:02x}" for p in board[CONF_MAC].parts) + "}"
        )
        cg.add(var.add_board(mac, frames, rssi))
    cg.add(var.set_channel_sensor(await sensor.new_sensor(config[CONF_CHANNEL])))
    cg.add(var.set_drops_sensor(await sensor.new_sensor(config[CONF_DROPS])))
    cg.add(var.set_bssid_sensor(await text_sensor.new_text_sensor(config[CONF_BSSID])))
