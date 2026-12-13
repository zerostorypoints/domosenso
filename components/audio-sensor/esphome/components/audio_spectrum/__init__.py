import esphome.codegen as cg
from esphome.components import esp32, microphone, sensor, text_sensor
import esphome.config_validation as cv
from esphome.const import (
    CONF_ID,
    CONF_MICROPHONE,
    CONF_NAME,
    DEVICE_CLASS_SOUND_PRESSURE,
    ENTITY_CATEGORY_DIAGNOSTIC,
    PLATFORM_ESP32,
    STATE_CLASS_MEASUREMENT,
    UNIT_DECIBEL,
    UNIT_PERCENT,
    UNIT_SECOND,
)

DEPENDENCIES = ["microphone"]
AUTO_LOAD = ["sensor", "text_sensor", "ring_buffer"]

CONF_SPECTRUM = "spectrum"
CONF_SPECTRUM_FINE = "spectrum_fine"
CONF_OCTAVES = "octaves"
CONF_NAME_PREFIX = "name_prefix"
CONF_LOAD = "load"
CONF_SPECTRUM_TIME = "spectrum_time"
CONF_CLOCK = "clock"
CONF_SAMPLE_RATE_ERROR = "sample_rate_error"
CONF_ONSETS = "onsets"
CONF_LIVE_GATEWAY = "live_gateway"
CONF_LIVE_FRAMES_SENT = "live_frames_sent"
CONF_REVERBERATION = "reverberation"
CONF_REVERBERATION_BANDS = "reverberation_bands"

# The band maths (spectrum_bands.h) assume this rate: the third-octave edges are fixed bins.
SAMPLE_RATE = 48000
# Newest esp-dsp 1.x on the ESP component registry, the same pin ESPHome's runtime_image uses.
ESP_DSP_VERSION = "1.8.2"

OCTAVE_LABELS = [
    "31.5 Hz",
    "63 Hz",
    "125 Hz",
    "250 Hz",
    "500 Hz",
    "1 kHz",
    "2 kHz",
    "4 kHz",
    "8 kHz",
    "16 kHz",
]

# Spelled out from the global namespace: spectrum_bands.h keeps its maths in a top-level
# audio_spectrum namespace (no ESPHome, for the host test), and main.cpp's `using namespace esphome`
# would make a bare audio_spectrum:: ambiguous.
audio_spectrum_ns = cg.global_ns.namespace("esphome").namespace("audio_spectrum")
AudioSpectrumComponent = audio_spectrum_ns.class_(
    "AudioSpectrumComponent", cg.Component
)

_octave_sensor_schema = sensor.sensor_schema(
    unit_of_measurement=UNIT_DECIBEL,
    accuracy_decimals=1,
    device_class=DEVICE_CLASS_SOUND_PRESSURE,
    state_class=STATE_CLASS_MEASUREMENT,
)


def _live_gateway(value):
    # The substitution defaults to "": no gateway, no ESP-NOW (SPEC-084 section 2).
    if value is None or value == "":
        return None
    return cv.mac_address(value)


def _live_only_with_gateway(config):
    # The Live frames sent sensor exists only on a board that sends.
    if config.get(CONF_LIVE_GATEWAY) is None:
        config.pop(CONF_LIVE_GATEWAY, None)
        config.pop(CONF_LIVE_FRAMES_SENT, None)
    return config


def _expand_octaves(config):
    # One prefix in the YAML instead of ten sensor blocks; each octave becomes a full sensor config.
    prefix = config[CONF_NAME_PREFIX]
    return [
        _octave_sensor_schema({CONF_NAME: f"{prefix} {label}"})
        for label in OCTAVE_LABELS
    ]


CONFIG_SCHEMA = cv.All(
    cv.Schema(
        {
            cv.GenerateID(): cv.declare_id(AudioSpectrumComponent),
            cv.Optional(
                CONF_MICROPHONE, default={}
            ): microphone.microphone_source_schema(
                min_bits_per_sample=16,
                max_bits_per_sample=16,
            ),
            cv.Optional(CONF_SPECTRUM): text_sensor.text_sensor_schema(),
            cv.Optional(CONF_OCTAVES): cv.All(
                cv.Schema({cv.Required(CONF_NAME_PREFIX): cv.string}),
                _expand_octaves,
            ),
            cv.Optional(CONF_LOAD): sensor.sensor_schema(
                unit_of_measurement=UNIT_PERCENT,
                accuracy_decimals=1,
                state_class=STATE_CLASS_MEASUREMENT,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
            ),
            # The shared time line (SPEC-082 Amendment 2): the grid index of the frame the
            # Spectrum beside it holds, the clock's state, the sample rate against the access
            # point's clock, and the hits per quarter hop.
            cv.Optional(CONF_SPECTRUM_TIME): text_sensor.text_sensor_schema(),
            cv.Optional(CONF_CLOCK): text_sensor.text_sensor_schema(
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
            ),
            cv.Optional(CONF_SAMPLE_RATE_ERROR): sensor.sensor_schema(
                unit_of_measurement="ppm",
                accuracy_decimals=2,
                state_class=STATE_CLASS_MEASUREMENT,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
            ),
            cv.Optional(CONF_ONSETS): text_sensor.text_sensor_schema(),
            # SPEC-082 section 1a: 31 thirds every second, 20-160 Hz from the decimated fine path
            # (bins 1.46 Hz), the rest from the 48 kHz path; each the mean of that second.
            cv.Optional(CONF_SPECTRUM_FINE): text_sensor.text_sensor_schema(),
            # The live path (SPEC-084): every frame by ESP-NOW, unicast to this gateway's MAC.
            cv.Optional(CONF_LIVE_GATEWAY): _live_gateway,
            cv.Optional(CONF_LIVE_FRAMES_SENT): sensor.sensor_schema(
                unit_of_measurement="/s",
                accuracy_decimals=1,
                state_class=STATE_CLASS_MEASUREMENT,
                entity_category=ENTITY_CATEGORY_DIAGNOSTIC,
            ),
            # SPEC-082 Amendment 3, type 3 (blind decay): the median T20 of the last 20 decays at
            # 500 Hz and 1 kHz, published on a change of 0.02 s, at most once a minute. ESPHome
            # entities carry no attributes, so the spec's `bands` attribute is its own text sensor:
            # JSON, per octave [median T20, median EDT, events counted], null without a value.
            cv.Optional(CONF_REVERBERATION): sensor.sensor_schema(
                unit_of_measurement=UNIT_SECOND,
                accuracy_decimals=2,
                state_class=STATE_CLASS_MEASUREMENT,
                icon="mdi:waveform",
            ),
            cv.Optional(CONF_REVERBERATION_BANDS): text_sensor.text_sensor_schema(
                icon="mdi:waveform",
            ),
        }
    ).extend(cv.COMPONENT_SCHEMA),
    _live_only_with_gateway,
    cv.only_on([PLATFORM_ESP32]),
)

FINAL_VALIDATE_SCHEMA = cv.Schema(
    {
        cv.Required(
            CONF_MICROPHONE
        ): microphone.final_validate_microphone_source_schema(
            "audio_spectrum", sample_rate=SAMPLE_RATE
        ),
    },
    extra=cv.ALLOW_EXTRA,
)


async def to_code(config):
    var = cg.new_Pvariable(config[CONF_ID])
    await cg.register_component(var, config)

    # Passive always: another meter keeps the microphone running, and stopping a source would stop
    # the shared microphone for everyone.
    mic_source = await microphone.microphone_source_to_code(
        config[CONF_MICROPHONE], passive=True
    )
    cg.add(var.set_microphone_source(mic_source))

    if spectrum_config := config.get(CONF_SPECTRUM):
        sens = await text_sensor.new_text_sensor(spectrum_config)
        cg.add(var.set_spectrum_sensor(sens))
    if octaves_config := config.get(CONF_OCTAVES):
        for i, octave_config in enumerate(octaves_config):
            sens = await sensor.new_sensor(octave_config)
            cg.add(var.set_octave_sensor(i, sens))
    if load_config := config.get(CONF_LOAD):
        sens = await sensor.new_sensor(load_config)
        cg.add(var.set_load_sensor(sens))

    if config_ := config.get(CONF_SPECTRUM_TIME):
        cg.add(var.set_spectrum_time_sensor(await text_sensor.new_text_sensor(config_)))
    if config_ := config.get(CONF_CLOCK):
        cg.add(var.set_clock_sensor(await text_sensor.new_text_sensor(config_)))
    if config_ := config.get(CONF_SAMPLE_RATE_ERROR):
        cg.add(var.set_rate_error_sensor(await sensor.new_sensor(config_)))
    if config_ := config.get(CONF_ONSETS):
        cg.add(var.set_onsets_sensor(await text_sensor.new_text_sensor(config_)))
    if config_ := config.get(CONF_SPECTRUM_FINE):
        cg.add(var.set_spectrum_fine_sensor(await text_sensor.new_text_sensor(config_)))

    if config_ := config.get(CONF_REVERBERATION):
        cg.add(var.set_reverberation_sensor(await sensor.new_sensor(config_)))
    if config_ := config.get(CONF_REVERBERATION_BANDS):
        cg.add(
            var.set_reverberation_bands_sensor(
                await text_sensor.new_text_sensor(config_)
            )
        )

    if (gateway := config.get(CONF_LIVE_GATEWAY)) is not None:
        cg.add(var.set_live_gateway(cg.ArrayInitializer(*gateway.parts)))
        if config_ := config.get(CONF_LIVE_FRAMES_SENT):
            cg.add(var.set_live_frames_sensor(await sensor.new_sensor(config_)))

    esp32.add_idf_component(name="espressif/esp-dsp", ref=ESP_DSP_VERSION)
