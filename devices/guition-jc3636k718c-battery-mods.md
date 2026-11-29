# Guition JC3636K718C: battery-sensing mods (charger STAT, MAX17048)

> **Not verified on a unit.** Nothing on this page has been built yet. The nets come from a
> public transcription of the vendor schematics, the figures from the parts' datasheets. Marks:
> **inference** is reasoned, not read from a source or measured; **to confirm** is a step of the
> test procedure below. The ESPHome snippets were checked with `esphome config` only (see Mod B
> for the version it needs).

Two hardware changes to the [JC3636K718C](guition-jc3636k718c.md) knob, each independent of the
other:

- **Mod A**, one wire and a diode: the charger's STAT pin to GPIO44. Gives a real **charging** and
  **full** state.
- **Mod B**, a MAX17048 fuel gauge on the cell. Gives a **state of charge** that means something,
  the real cell voltage even on USB, and a charge rate.

Designators and FPC pins below are from M0LTE's transcription of the vendor schematics
([esp32-knob docs/hardware.md][m0lte]), cited as B-pN (base board page N) and M-pN (main board
page N). The vendor package (`JC3636K718_knob_EN.zip`, schematics `JC3636K718.pdf` and
`JC3636K718_P.pdf`) is linked from [gaggimate-knob-screen docs/HARDWARE.md][gaggimate]; it was not
opened for this note.

## Why: what the stock board can and cannot know

| | on the stock board | source |
|---|---|---|
| charger | **ETA6003Q3Q** (U1, QFN3x3-16), switching charger with power path; ENB, NTC and ENPPB tied to GND (always charging, no thermistor, no ship mode) | [m0lte] B-p3; [ETA6003 datasheet][eta] |
| charger status | **STAT** (pin 9, open drain, 0.2 V at 10 mA) drives the white LED1 through 5.1 k from POWER_SYS; **not connected to the ESP32** | [m0lte] B-p3; [eta] pin table |
| power path | USB → U1 → SYS = POWER_SYS → slide switch SW2 → **VCC_OUT** (the main board's "5V") | [m0lte] B-p2 |
| battery ADC | **GPIO6 = VCC_OUT / 2** (10 k / 10 k, no capacitor): the system rail after the switch, **not the cell** | [m0lte] B-p1, B-p2 |
| VBUS or BAT+ to a GPIO | none ("No GPIO senses VBUS or charge state") | [m0lte] B-p1..p3 |
| cell | U23, 2-pin 1.25 mm: pin 1 BAT+, pin 2 GND; capacity not published | [m0lte] B-p2 |

What follows from that:

- **On USB** the ETA6003 regulates SYS itself (VSYSMAX 4.5 V; one unit measured 4.39-4.41 V). The
  cell sits behind the charge path, so preconditioning, constant current, constant voltage and
  "done" all read the same on GPIO6. "On USB" is reliable (rail above about 4.25 V); "charging" and
  "full" are not readable. The firmware cannot pause the charge to look at the cell either: ENB is
  hard-wired to GND.
- **On battery** the rail is the cell through the 50 mΩ BATT-to-SYS switch, so GPIO6 is about the
  cell voltage under load. A voltage curve on it is **±10-15 %** in the flat middle of a Li-ion
  curve (3.65-3.85 V, where 10 mV is several %), because a small cell's internal resistance sags
  the reading by 20-60 mV between idle and screen plus Wi-Fi (**inference**, from typical small
  LiPo cells; the cell here is uncharacterised).
- **There is no full state.** The datasheet's charge facts (CV 4.2 V, 4.16-4.24 V; end of charge at
  10 % of the fast-charge current; restart 150 mV below CV; timers 120 min precondition and
  960 min fast charge) all happen out of the ESP32's sight.

The charge current is set by ISET1 = 2.2 k (R40), USB_DET at its default low; the datasheet's
`Icharge = 1 V × 1000 / RISET1` gives about **0.45 A** and an end of charge near 45 mA
(**inference**: the formula applied to the transcribed resistor).

## The base board's FPC: pins used here

The two boards are joined by a 20-pin FPC (FPC6 on both). On the base board **U0TX, U0RX, TP_SDA,
TP_SCL, EC2_A and EC2_B arrive but connect to nothing** (B-p1). The cable flips the numbering:
**main pin N = base pin 21 − N** (M-p1, B-p1).

| signal | main board pin | base board pin (21 − N) | used by |
|---|---|---|---|
| VCC_OUT ("5V") | 1, 20 | 20, 1 | — |
| GND | 2, 19 | 19, 2 | reference for tests |
| U0TX (GPIO43, 470 Ω in series, ROM boot log) | 3 | 18 | **nothing: it is the neighbour of GPIO44, do not bridge** |
| **U0RX (GPIO44)** | 4 | **17** | Mod A (or Mod B's ALRT) |
| **TP_SDA (GPIO9)** | 15 | **6** | Mod B |
| **TP_SCL (GPIO10)** | 16 | **5** | Mod B |

The base pin numbers are the transcription's rule applied to its table: **confirm each pin before
soldering** (GND and VCC_OUT by continuity to U23 pin 2 and to SW2's output; GPIO44 with the
firmware check in Mod A, step 3; SDA and SCL with an I²C scan after Mod B). The FPC connector's
pitch is not in the transcription (**inference**: 0.5 mm, typical for a 20-pin board-to-board FPC):
measure it before choosing the wire.

The bus on the main board has 2.2 k pull-ups to 3V3 (R56 on SDA, R57 on SCL; M-p1, M-p5) and
carries the touch controller (0x15) and the haptic driver (0x5A).

## Mod A: charger STAT to GPIO44

### The net to tap

STAT is U1 pin 9. Soldering to a QFN pin is not needed: STAT continues to LED1 and its 5.1 k
resistor (POWER_SYS → 5.1 k → LED1 → STAT, the order of resistor and LED not given in the
transcription; the resistor has no designator there). Tap the **pad on the LED1/5.1 k string that
has continuity to U1 pin 9**.

How to find it, with the cell unplugged and USB out:

1. Find U1: the 16-pin 3 × 3 mm QFN marked `ETA6003`, next to the USB-C socket and the inductor.
   Pin 1 is at the dot; pins count anticlockwise seen from above, four per side, so **pin 9 is the
   first pin of the third side**, the side opposite pin 1's, at the corner next to pin 8
   (**inference**: standard QFN numbering, as in the datasheet's pin drawing).
2. Find LED1, the white LED on the base board (the charge LED, not the ring).
3. Multimeter in continuity mode: one probe on U1 pin 9's toe, the other on each pad of LED1 and of
   the resistor next to it. The pad that beeps (about 0 Ω) is the STAT node. The other end of the
   string should beep to SW2's input side (POWER_SYS).
4. Cross-check in diode mode: from the STAT pad, the LED conducts in one direction only and lights
   faintly; that marks its cathode side.

Expected voltages at the STAT pad, measured against GND before any wire goes on
(**inference** from the LED wiring; **to confirm**, it is test step T1):

| state | LED1 | STAT pad |
|---|---|---|
| USB in, charging | on | about 0.2 V (STAT sinking) |
| USB in, charge done | off | near POWER_SYS, about 4.4 V (pulled up through LED1 and 5.1 k, STAT open) |
| no USB, on battery | off | near the cell voltage, 3.0-4.2 V (STAT open) |

The ETA6003 datasheet says only "Status pin for Charging status indications. An open drain device
capable of driving 10mA current" ([eta], pin 9). It does not say whether STAT blinks on a fault or
a timer expiry; watch the LED through one charge (T1) before trusting the mapping.

### The circuit

```
 STAT pad ──|<|── GPIO44 (base FPC pin 17) ── ESP32-S3 internal pull-up to 3V3
        cathode  anode
        (Schottky: BAT54 family or similar)
```

- **Diode cathode to the STAT pad, anode to GPIO44.** STAT low pulls GPIO44 to about 0.2 V + the
  diode's forward drop at the pull-up's tens of µA, so roughly 0.3-0.45 V: a clean low
  (**inference**: an ESP32-S3 input reads low below 0.25 × VDD ≈ 0.8 V, from the ESP32-S3
  datasheet's DC characteristics as recalled, not re-read for this note). STAT open: the STAT node
  sits at 3-4.4 V, the diode is reverse biased, and the pull-up holds GPIO44 at 3.3 V.
- **Why the diode.** The STAT node is pulled toward POWER_SYS, up to about 4.5 V on USB: wired
  straight, it would push more than 3.3 V into GPIO44 and current through the pin's clamp diode.
  With the knob switched off and charging (SW2 open, 3V3 down, U1 still on USB), a direct wire would
  also back-power the ESP32 through that clamp. The diode only lets GPIO44 be pulled low, never
  driven high. A 10-22 k series resistor that leans on the clamp diode also works, but leaks current
  into the 3V3 rail and does not stop back-powering; the diode is cleaner.
- **The internal pull-up** (about 45 kΩ, **inference**: ESP32-S3 typical) is enough; no external
  resistor. Its current through STAT when low (about 70 µA) is nothing next to the LED's 10 mA.
- LED1 keeps working as before.

ESPHome (valid with `esphome config` on 2026.9.1; the pin is free in the catalog's firmware, whose
logger uses ESPHome's default for the ESP32-S3, `USB_SERIAL_JTAG` ([logger docs][logger])):

```yaml
binary_sensor:
  - platform: gpio
    id: knob_charger_stat
    name: Charger STAT
    entity_category: diagnostic
    pin:
      number: GPIO44
      mode:
        input: true
        pullup: true
      inverted: true  # on = STAT low = charging (inference, confirmed by T1)
    filters:
      - delayed_on_off: 2s  # a blinking fault mode, if there is one, should not flicker the state
```

The states the firmware would then report (**inference**, rules to confirm with T1):

| state | rule |
|---|---|
| charging | STAT low |
| full | on USB (rail above 4.25 V) **and** STAT open |
| on battery | rail below 4.25 V |

After "done" the charger restarts below CV − 150 mV ([eta]); on USB the knob is fed by the
converter, not the cell, so a restart during a long stay on the charger should be rare
(**inference**). Expect it anyway, and do not latch "full".

### Risks

- **GPIO44 is U0RXD.** It is not a strapping pin. The ROM and the bootloader print on U0TX
  (GPIO43); RX only matters for a UART download, which this board does not use (it flashes over
  USB-Serial-JTAG). A low on RX while charging during boot should be harmless (**inference**).
  Keep the logger on `USB_SERIAL_JTAG`: a `logger: hardware_uart: UART0` would claim the pin.
- **The neighbour is U0TX** (base pin 18), which the ROM drives at every boot. A bridge between
  pins 17 and 18 puts the boot log on STAT and STAT on the TX line. Inspect under magnification and
  check pins 17-18 for no continuity before closing.
- **No deep-sleep wake.** GPIO44 is not an RTC GPIO (the ESP32-S3's are GPIO0-21), so plugging in
  the charger cannot wake the knob from deep sleep through STAT; the firmware's existing "woken,
  watch the rail" path stays as it is.
- **ESD and handling.** Unplug the cell at U23 and the USB cable before soldering; work on a mat
  with a wrist strap. GPIO44 now has a wire on it: keep it short and taped down, away from the USB
  socket.
- **The FPC pad.** A 0.5 mm pitch connector pin lifts easily. Use thin wire, solder to the
  connector's foot or the trace stub behind it, then strain-relieve the wire with Kapton tape and a
  dot of UV glue.
- A permanent short of the STAT pad to GND only keeps LED1 on; charging is not affected
  (**inference**: STAT is an output).

### Tools and parts

- Fine-tip iron (conical or knife, 0.2-0.5 mm), flux, thin solder, isopropyl alcohol.
- 0.1-0.2 mm enamelled copper wire or 30 AWG wire-wrap wire, about 5-10 cm.
- One Schottky diode, small: BAT54WS (SOD-323) or a BAT54 in SOT-23 (pins 1 anode, 3 cathode;
  check the variant's marking: the BAT54A/C/S are dual parts). A 1N5819 works electrically but is
  large.
- Multimeter (continuity, diode, DC volts), magnifier or microscope, Kapton tape, UV glue or hot
  glue, plastic spudger to open the case, ESD mat and strap.
- A USB-C inline power meter (to see the charge current fall at the end of charge).
- A 1 k resistor for the pin check.

### Steps

1. Open the knob, unplug the cell from U23.
2. Find the STAT pad (above). With the cell back in and USB in, measure it (test step T1, the
   first readings). Unplug cell and USB again.
3. **Confirm GPIO44 before soldering the diode:** flash a firmware with the binary sensor above,
   tack the wire to base pin 17 only, and touch its free end to GND through 1 k. The sensor must
   follow (on while touched). Nothing changes: wrong pin. Remove the wire if so.
4. Solder the diode: anode to the wire from pin 17, cathode to the STAT pad. Insulate with Kapton.
5. Check: no continuity from pin 17 to pin 18 or to GND; diode mode from pin 17 to STAT reads a
   Schottky drop (0.15-0.35 V) one way only.
6. Reassemble, then run T1 to T3.

## Mod B: a MAX17048 fuel gauge

### The part

The **MAX17048** is a 1-cell ModelGauge fuel gauge: no sense resistor, no capacity setting, a
preloaded model, I²C ([MAX17048 datasheet][max]). From the datasheet:

| | value |
|---|---|
| sense and supply | **VDD is both**: "Connect to positive battery terminal" (MAX17048); CELL is "not internally connected" on the MAX17048 |
| VDD range | 2.5-4.5 V operating; voltage measurement range 2.5-5 V |
| voltage error | ±7.5 mV at 3.6 V and 25 °C, ±20 mV over temperature; register LSb 78.125 µV |
| supply current | 23 µA typical, 40 µA max active; 3 µA hibernate (4 µA with the reset comparator on); 0.5 µA sleep |
| hibernate | automatic: entered when the charge rate stays below the threshold for 6 min; ADC every 45 s instead of 250 ms |
| I²C | 7-bit address fixed at **0x36** (`0110110`, 0x6C write / 0x6D read); SDA open drain; SCL and SDA have internal pull-downs to sense a disconnected bus; I/O up to 5.5 V |
| ALRT | open drain, active low, optional; alerts on low SOC (1-32 %), 1 % change, over and under voltage, reset |
| CRATE | charge or discharge rate, 0.208 %/h per LSb, "not for conversion to ampere" |
| sleep | only when MODE.EnSleep = 1 (POR default 0), then by CONFIG.SLEEP or by holding SDA and SCL low for tSLEEP (1.75-2.5 s) |

0x36 does not clash with the bus's 0x15 (touch) and 0x5A (haptics).

### The breakout to buy

| board | notes |
|---|---|
| [Adafruit MAX17048 (product 5580)][ada] | 25.7 × 20.3 × 7.2 mm with its two JST-PH and two STEMMA QT connectors; SDA and SCL have 10 k pull-ups and INT (ALRT) 10 k to VIN; a green "on" LED with a cut jumper ([Adafruit pinouts][adapins]); VIN 3-5 V. Too big as sold: the connectors would come off. |
| SparkFun MAX17048 (Qwiic) | the same chip on a Qwiic board; its pull-up and power layout were not read for this note: check its schematic as below. |
| generic "MAX17048 module" | small boards from marketplaces, layouts vary; check the chip's marking (`17048`, not a MAX17043) and the schematic as below. |

**Whatever the board, check two things on it with a multimeter before wiring** (**inference**,
from the datasheet's pinout and this bus):

1. The chip's **VDD connects straight to the battery pad** (BAT+ or the JST's +), with its 0.1 µF
   to GND. A board that feeds VDD from a regulator on VIN does not measure the cell: do not use it.
2. **No pull-up on SDA or SCL goes to the battery pad.** The main board's 2.2 k to 3V3 already pull
   the bus up; a pull-up to the cell would drive up to 4.2 V into GPIO9 and GPIO10. Pull-ups to VIN
   are harmless if VIN stays unconnected (the base board has no 3V3 pin on the FPC) (**inference**:
   on the Adafruit board VIN feeds the pull-ups and the LED, not the chip; **to confirm** on its
   schematic before relying on it). Remove or cut any pull-up that is not.

### Wiring

| gauge pin | to | why |
|---|---|---|
| VDD (BAT+ on the breakout) | **U23 pin 1, BAT+, cell side** | the gauge must see the cell itself (below) |
| GND | **U23 pin 2** | a short return at the cell, so the ground trace's drop stays out of the reading (**inference**) |
| SDA | base FPC pin 6 (TP_SDA → GPIO9) | unused on the base board (B-p1) |
| SCL | base FPC pin 5 (TP_SCL → GPIO10) | unused on the base board (B-p1) |
| ALRT | unconnected, or GPIO44 (base pin 17) when Mod A does not use it | the firmware polls over I²C; an alert only saves polling |
| QSTRT | GND (most breakouts tie it already) | the datasheet: "Connect to GND if not used" |
| VIN | unconnected | see the breakout check |

**Why on the cell, before the switch** (reasoned from the power tree; **inference**):

- The gauge's model needs the **cell's own voltage**. Every other node on the board is SYS: POWER_SYS
  before SW2 and VCC_OUT after it are the charger's regulated output on USB (about 4.4 V, whatever
  the cell does) and the cell minus the power path's drop on battery. Only BATT (U1 pins 14 and 16,
  U23 pin 1) is the cell.
- On the cell the gauge **stays powered with the knob switched off**, so it keeps tracking a charge
  while the knob is off on USB and its own self-discharge in storage. After SW2 it would lose power
  at every switch-off and quick-start at the next power-on from a loaded, unrelaxed cell, which is
  where ModelGauge's first estimate is worst ([max], "Battery Insertion").
- Cost: the gauge draws 3-4 µA in hibernate (40 µA worst active) from the cell even when the knob
  is off; for a cell of a few hundred mAh that is months to years (**inference**, the cell's mAh is
  unknown). The switch no longer isolates the cell completely; for long storage, unplug U23.

**With the knob switched off the bus is low** (3V3 down, the 2.2 k pull-ups at 0 V). The gauge
sleeps on a low bus only when MODE.EnSleep = 1, which is 0 after its POR ([max], "Sleep Mode"), so
it keeps running (**inference**: as long as nothing sets EnSleep; **to confirm** by T4). For the
same reason the knob firmware must **not** call `max17048.sleep_mode` before its deep sleep:
hibernate at 3 µA already does what is wanted, and a sleeping gauge misses the charge that follows.

The wires between the gauge and the FPC pads add a few pF to a bus that already runs to the base
board (TP_SDA/TP_SCL are on the FPC today); 5-10 cm should be fine at ESPHome's default I²C speed
(**inference**).

### Mechanical fit (unknowns)

Not measured: the free space between the base board and the housing, the cell's size and position,
and where a board of about 20 × 15 × 2 mm (a breakout without connectors) could sit. Measure with
calipers once the knob is open. Options in order: a small generic module stuck to the cell with
double-sided foam tape; the Adafruit board with its JST and STEMMA QT connectors removed (about
25.7 × 20.3 mm, connectors off); a bare MAX17048 (TDFN-8 2 × 2 mm) dead-bugged with its 0.1 µF next
to U23, for someone at ease with it. Keep the gauge off the charger's inductor (heat, switching
noise) and insulate its underside with Kapton.

### Firmware

**The `max17048` platform arrived in ESPHome 2026.11.0.** `esphome config` with the snippet below
fails on 2026.9.1 and 2026.10.0 ("Platform not found: 'sensor.max17048'") and passes on 2026.11.0
and 2026.11.1 (checked on 2026-11-29). The knob component pins `min_version: 2026.9.0`, so using
the gauge needs a newer ESPHome. Until then, `max17043` (present in 2026.9.1, voltage and level,
no rate) reads the same VCELL and SOC registers at the same address and should work as a stopgap
(**inference**: the register map matches; not tried on a MAX17048).

The platform ([ESPHome max17048][esph]): `battery_voltage` (V), `battery_level` (%), `rate` (%/h,
positive while charging), `address` (default 0x36), `update_interval` (default 60 s), and the
`max17048.sleep_mode` action (not used here, see above). It retries every update and logs a
warning when the gauge does not answer, and resets a CONFIG value left by other firmware.

```yaml
sensor:
  - platform: max17048
    id: knob_gauge
    i2c_id: knob_i2c  # the touch and haptics bus, GPIO9 / GPIO10
    address: 0x36
    update_interval: 30s
    battery_voltage:
      id: knob_cell_voltage
      name: Cell voltage
      entity_category: diagnostic
    battery_level:
      id: knob_gauge_level
      name: Battery (gauge)
    rate:
      id: knob_gauge_rate
      name: Charge rate
      entity_category: diagnostic
```

### How the knob firmware would use it (intended, not implemented)

Today `knob_ui` takes one sensor, `battery: battery_voltage` (the GPIO6 rail), and derives the
percentage, Charging and Battery low from it (`components/knob/esphome/ui.yaml`). The intended
change:

- `knob_ui` gains optional inputs: `fuel_gauge_level`, `fuel_gauge_voltage`, `fuel_gauge_rate`
  (the sensors above) and `charger_stat` (Mod A's binary sensor). A package of the component
  (`battery-mods`, or two switches in the inputs) adds the sensors only on a modded knob; a stock
  knob builds as today.
- **Percentage:** the gauge's `battery_level` whenever it has a state no older than two update
  intervals; else the rail estimate as today. The same source drives the launcher, the low warning
  at 20 %, the power-down at 10 % and Home Assistant's Battery. On USB the gauge keeps reporting
  (the rail estimate is "unknown" there today).
- **On USB:** still the rail (above 4.25 V); the gauge's voltage is the cell's and cannot tell.
- **Charging:** STAT low when Mod A is present; else, with the gauge only, on USB and `rate`
  above +1 %/h (**inference**, threshold to set from T2's log).
- **Full:** on USB and STAT open (Mod A); with the gauge only, on USB, cell voltage at or above
  4.15 V and `rate` below 1 %/h for 10 min (**inference**: the CV tail). With both, STAT decides
  and the gauge's level is shown as it is (ModelGauge may read 95-99 % at termination).
- **Deep sleep:** unchanged, without `max17048.sleep_mode`.
- A failed gauge (no answer, NaN) falls back to the rail and logs it; it never blocks the
  power-down.

## Doing A and B together

They share nothing but GND and the base board: STAT takes GPIO44, the gauge takes TP_SDA and
TP_SCL, and the gauge's ALRT stays unconnected. Open the knob once, do Mod A's steps 1-5, then
Mod B's wiring, then the I²C scan (the log should list 0x15, 0x36 and 0x5A). Together they give
the charger's own done signal and a gauge percentage; each cross-checks the other in T2 (STAT
opens near 4.2 V cell voltage with `rate` falling toward 0).

## Test procedure

Log everything in Home Assistant (history of the rail, Charger STAT, Battery (gauge), Cell
voltage, Charge rate) and note the USB meter's current by hand at the marked moments.

- **T1, STAT through one charge** (Mod A; the first readings can be taken with a multimeter before
  any wire). Run the knob down to about 30-50 %, plug USB in: LED on, STAT low, input current at
  its highest. Leave it until the LED goes off: note the time, STAT (open?), the input current
  (should fall to the knob's own idle draw), and, with Mod B, the cell voltage (expect 4.16-4.24 V).
  Watch for blinking at any point. Unplug: STAT open on battery. This confirms or corrects the
  STAT table.
- **T2, full charge log.** From about 10 % to done, sampled by the firmware: time to done, the
  rail on USB through the whole charge (does it stay at about 4.4 V while a flat cell takes full
  current?), the gauge's level and rate, the cell voltage. Stay on USB another 3 h: any restart
  (STAT low again)?
- **T3, discharge log.** From done, unplugged, the knob in normal use until the power-down at
  10 %: the gauge's level against the rail estimate, the cell voltage at the power-down, the
  hours. With the gauge, the rail's error against the cell shows the load sag.
- **T4, charge while off** (Mod B). Switch the knob off at about 40 % (the gauge's level), charge
  on USB for 1 h with the switch off, switch on: the gauge's level must have risen (it stayed
  awake on a low bus) and must not jump back to a quick-start value.
- **The cell's label:** its mAh and part number, read when the knob is open.

## Reporting results

Open an issue in the catalog (device report, docs/ISSUES.md) titled
`JC3636K718C battery mods: results`, with: which mods were built; photos of the joints; the board
markings (main and base, any revision); the confirmed base FPC pins and the STAT pad's location;
T1's table as measured; T2 and T3 as CSV exported from the Home Assistant history; T4's before and
after; the cell's mAh; anything that did not match this page. This page then loses its
"not verified" banner, and the confirmed values move into it with the date and "one unit".

## Sources

- M0LTE, [esp32-knob docs/hardware.md][m0lte]: schematic transcription (U1, STAT, LED1, R40, SW2,
  U23, FPC6 pin table, R56/R57, unused base-board nets).
- Bridgee, [gaggimate-knob-screen docs/HARDWARE.md][gaggimate]: the vendor package link.
- ETA Solutions, [ETA6003 datasheet][eta] (Waveshare mirror): pin table, STAT, SYS, charge
  thresholds and timers, ISET formula.
- Analog Devices (Maxim), [MAX17048/MAX17049 datasheet][max], Rev 7: pins, currents, address,
  sleep and hibernate, registers.
- ESPHome, [MAX17048 sensor][esph] and [logger][logger] (`USB_SERIAL_JTAG` default on the
  ESP32-S3).
- Adafruit, [MAX17048 product 5580][ada] and [pinouts][adapins].
- [MichalZaniewicz/esphome-guition-jc3636k718c-va][mz]: an independent configuration that agrees
  with the transcription (ETA6003, no STAT on a GPIO, no capacitor on the ADC pin).

[m0lte]: https://github.com/M0LTE/esp32-knob/blob/main/docs/hardware.md
[gaggimate]: https://github.com/Bridgee/gaggimate-knob-screen/blob/main/docs/HARDWARE.md
[eta]: https://files.waveshare.com/upload/3/3f/ETA6003.pdf
[max]: https://www.analog.com/media/en/technical-documentation/data-sheets/MAX17048-MAX17049.pdf
[esph]: https://esphome.io/components/sensor/max17048/
[logger]: https://esphome.io/components/logger/
[ada]: https://www.adafruit.com/product/5580
[adapins]: https://learn.adafruit.com/adafruit-max17048-lipoly-liion-fuel-gauge-and-battery-monitor/pinouts
[mz]: https://github.com/MichalZaniewicz/esphome-guition-jc3636k718c-va
