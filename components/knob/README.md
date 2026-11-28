# knob: field notes

A handheld round controller driven by Home Assistant (SPEC-058): a rotary knob around a 360x360
round touch screen, a haptic motor and an LED ring. The firmware is fixed and knows kinds of view
(Overview, Media, Light); the areas, entities and quick actions arrive from Home Assistant as data,
built by the `domosenso_knob` integration. Board, parts and pins:
[devices/guition-jc3636k718c.md](../../devices/guition-jc3636k718c.md).

0.1.0 is the prototype: the carousel and the apartment overview, Media and Light in an area that
has both, quick actions, and the dim and start-view settings.

## The board in brief

- **Download mode.** The power switch is the only power cycle: switch off, hold BOOT, switch on,
  release BOOT. The USB-Serial/JTAG port then shows up (`/dev/cu.usbmodem…` on macOS,
  `/dev/ttyACM…` on Linux).
- **The encoder is two switches, not a quadrature encoder, and has no press.** Each detent gives one
  short pulse on GPIO1 (clockwise) or GPIO2 (anticlockwise), active low. The firmware counts them
  with its own interrupt component `knob_encoder`, a pulse-length decoder ("Measured" below);
  ESPHome's `rotary_encoder` misreads them, and polled `gpio` binary sensors lose steps while the
  display redraws. A tap on the screen is the press.
- **GPIO0 is BOOT and the LED ring's data line.** ESPHome warns about the strapping pin; the
  firmware sets `ignore_strapping_warning`. The ring stays dark while the board resets, which is
  harmless.

## Back up the factory firmware first

The first flash replaces the vendor's firmware as a whole, with the component's own 16 MB partition
table. Read the full flash before it, so the board can go back:

```bash
# Download mode first (above). <port> is the board's USB port.
uvx esptool --chip esp32s3 --port <port> flash-id          # expect 16MB
uvx esptool --chip esp32s3 --port <port> read-flash 0 0x1000000 jc3636k718c-factory.bin
```

Keep the 16 MB file somewhere that is backed up, outside any repository. To restore it:

```bash
uvx esptool --chip esp32s3 --port <port> write-flash 0 jc3636k718c-factory.bin
```

Then switch the board off and on.

## Manual steps

None of these is done by `domosenso`; a person does them once per knob.

1. **The first flash, over USB.** From a catalog checkout, in download mode:

   ```bash
   uvx --from esphome==2026.9.1 esphome run components/knob/esphome/knob.factory.yaml --device <port>
   ```

   The factory image is the knob firmware with Improv over USB serial and a fallback access point:
   give it the Wi-Fi from web.esphome.io, or join its access point. **Flash the device file that
   `domosenso add` wrote (`esphome/<name>.yaml`) over the air right after provisioning:** the
   factory image has an open fallback access point and OTA without a password, the device file
   has neither. Every later firmware goes over the air too.
2. **Adopt the node** in Home Assistant: Settings → Devices & services → Discovered → ESPHome, with
   the API key from the home's ESPHome secrets.
3. **"Allow the device to perform Home Assistant actions" is not needed**; leave it off. Home
   Assistant 2026.9's ESPHome integration fires the knob's `esphome.*` events without it, and Home
   Assistant calling the knob's own actions (`knob_set_model` and the others) never needs it.
4. **Install `domosenso_knob` through HACS.** It lives in its own repository,
   https://github.com/docere-priv/domosenso-knob: add it in HACS as a custom repository of type
   Integration and install it (or copy `custom_components/domosenso_knob/` by hand). Restart Home
   Assistant, then Settings → Devices & services → Add integration → Domosenso Knob, and pick the
   knob. `domosenso status` lists it as `integration domosenso_knob (manual)`.
5. **Register the settings dashboard.** `domosenso render` writes `dashboards/knob-settings.<lang>.yaml`
   (one per language of the component) and installs the card `custom:knob-settings-card` with its
   Lovelace resource. Add each file to the `lovelace: dashboards:` of `configuration.yaml`, for
   admins only, since the integration's settings commands are:

   ```yaml
   knob-settings:
     mode: yaml
     title: Knob settings
     icon: mdi:knob
     filename: dashboards/knob-settings.en.yaml
     show_in_sidebar: true
     require_admin: true
   ```

## Settings dashboard

One card, `custom:knob-settings-card` (`entry_id` optional: without it, the one loaded knob; `lang`
from the render). It edits the integration's store per Home Assistant area: shown on the knob, the
order, the views (Media, Light, Climate & air), the media player (Default: the home's rooms sensor,
else the area's own) and the favourite scenes in order (none chosen: all of the area's scenes); the
area's and the apartment's quick actions (label, icon — kept but not drawn on the knob yet — ask
before starting; up to 12 each; one Home Assistant no longer has is marked not found); and the
radar link (the screen follows a presence sensor, else it only dims). **A room's views also decide
whether it is in the menu's modes**: without Media it is not in Media, and so on; a room with no
view is hidden. Dim after, dim level, active brightness and the volume and brightness steps are the
integration's number entities on the knob's device, found by their translation keys; each row opens
Home Assistant's more-info. A change reaches the knob at once, or on its next connect.

## Measured

From the first unit (2026-11-28):

- **Encoder.** One active-low pulse per detent on the line of the turn's direction, 3.9-80 ms long;
  the other line shows glitches shorter than 30 us. The `knob_encoder` pulse-length decoder
  (`min_pulse` 1 ms) counted 1..10, 1..20 and 1..50 detents and back to 0 with no wrong step,
  including fast turns. A polled `gpio` binary sensor lost steps while the display redrew.
- **Battery rail.** 4.39-4.41 V on USB, 4.06 V on the battery; the ring treats a rail above 4.25 V
  as USB. The charger's status line is not readable, so there is no "full" state.
- **Backlight, provisional.** The lowest visible level is not settled. The backlight light has no
  gamma (`gamma_correct: 1.0`): with ESPHome's default 2.8 a dim level of 10 % was a 0.16 % duty and
  the screen went dark. knob_ui maps levels 1-100 % onto the duties from `BACKLIGHT_MIN_DUTY`
  (knob_ui.h, provisional 2 %) to 100 %; the lowest visible duty is found with
  `tools/knob_probe.py --duty-sweep` in the integration's repository (`knob_set_screen` mode
  `duty:<per mille>`, a development mode the integration never sends; it ends by itself after
  60 s).

Not measured yet:

- the throttle of values sent while turning (planned: at most 5 per second, a trailing final
  value);
- the latency of blind volume, from the detent to the player.

## Protocol v1

The firmware and the integration agree on SPEC-058's protocol and nothing else: four ESPHome API
actions down (`<node>_knob_set_model`, `_knob_set_values`, `_knob_set_settings`,
`_knob_set_screen`) and one event up, `esphome.knob_input`. A protocol change is a new protocol
version; a knob whose firmware and integration disagree shows "update the integration".

The firmware draws at most 16 carousel entries, 12 quick actions per list, 24 scenes and 8 inputs
per area and 48 characters per label (an input's name arrives whole, for `select_source`, and is
cut for display), and takes a model of at most 32768 bytes: a larger one is refused and the
previous one kept (above 24576 bytes it logs a warning). The integration measures the model before
sending it and, above 32768 bytes, cuts scenes per area, then inputs, until it fits. Each model's length is
logged (`set_model: <n> bytes`). A demo home's model is about 1.2 KB.
