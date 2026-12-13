# The room's modes view: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a `modes` sound map that computes any space's room modes from its floor plan, drives them from the boards (thirds now, fine complex bass when the transport delivers type-2 frames), paints them as relief, water or wind, and gets a readout panel on the media screen.

**Architecture:** pure modules under `components/floorplan/cards/lib/` (solver, cache, drive, fit, looks), each tested with `node --test`; the floorplan card gains a host-only `modes` map that runs them; the media screen passes the map and look and draws the panel from an event the card emits. Type-2 frames enter through a small `FrameSource` interface that the transport's client implements later; without one the map runs on thirds.

**Tech Stack:** plain ES modules, Canvas 2D, WebGL 1 (water only), a Web Worker, IndexedDB; Jinja templates and YAML for the media screen's helpers; node ≥ 22 tests, happy-dom.

**Spec:** `.ai/specs/SPEC-083-2026-12-13-room-modes-view.md` (approved 2026-12-13); payloads in `.ai/specs/SPEC-082-2026-12-12-audio-sensor-pdm-measurement-firmware.md`, Amendment 3.

## Global Constraints

- `c` = 343 m/s; cell `h = clamp(√(area / 6000), 0.06, 0.12)` m; walls rigid; closed doors and openings to other rooms are wall; the space is the rooms of one `open_spaces` group.
- Ceiling: the floor's `ceiling`, default 2.5 m; field drawn at `sound_modes_height`, default 1.0 m; speakers at z 0.9 m; boards at their point's `z` (schema default 0.8).
- `sound_modes_fmax` default 250 Hz, accepted 100–300; `sound_modes_look` `relief` (default) | `water` | `wind`.
- Fit: at most 4 modes per bin, a mode covers bins within `f_m ± 1.1 / T_m`; ridge towards the speakers' coupling; at least 3 boards in one grid window, else thirds.
- Decay: −60 dB in `T` after release; never slower than measured; "estimated" (Sabine, default absorption) or "measured" (type-3 events, `sensor.<device>_reverberation` attributes).
- No look changes luminance by more than 10 % more than 3 times a second; reduced motion: relief at most once a second, water and wind fall back to relief.
- Water's idle swell at most 6 % of full; wind about 1 500 particles, 1.1 s trails.
- `modes` is host-only: the card's own map buttons do not offer it (not on the Ramka and Pocket for now).
- Panel copy: Polish note names C, Cis, D, Dis, E, F, Fis, G, Gis, A, B, H with the octave; the home's decimal separator; thirds-only says the third ("bass around 100 Hz"), never a note. Every string in en, de and pl translations (`no-literals.test.mjs` enforces it).
- No version bump (the maintainer's call); no home's names, rooms or entity ids in the catalog.

## Review Focus

- A space with no speakers on the plan: the map shows the field from the boards alone with coupling 1 for every mode, no NaN, no cabinets.
- Fewer than 3 boards online, or a board's spectrum `unavailable`: the drive falls back to thirds for that window, the panel says thirds, no stale fine amplitudes linger past one decay time.
- The plan edited while the worker computes: the result for the old key is dropped, the new key computed; the map never paints modes of a different space.
- IndexedDB missing or throwing (private window, kiosk profile): modes computed each load, map works.
- A large open space (150 m², h at 0.12 m, about 10 000 cells): solver within the budget, no main-thread stall (worker only).

---

### Task 1: The space's grid and its 2D modes

**Files:**
- Create: `components/floorplan/cards/lib/modes.js`
- Test: `components/floorplan/cards/lib/modes.test.mjs`

**Interfaces:**
- Produces:
  - `cellSize(area: number) -> number`
  - `spaceGrid(polygons: number[][][], h: number) -> {x0, y0, h, W, H, mask: Uint8Array, index: Int32Array /* cell → grid, ordered for the smaller bandwidth */, n: number}`
  - `modes2d(grid, {fMax: number, c?: number}) -> Array<{f: number, shape: Float32Array /* length n, max |·| = 1 */}>` (the constant mode excluded, ascending f)

- [ ] **Step 1: Write the failing tests**
  - `rectangle 4.0 × 5.2 m matches c/2·√((m/Lx)²+(n/Ly)²) within 0.5 % up to 200 Hz`: every analytic (m,n) ≠ (0,0) under 200 Hz has a computed f within 0.5 %, and the count is equal.
  - `rectangle shapes correlate above 0.99 with cos·cos` for the first 6 non-degenerate modes.
  - `L-shape first 8 frequencies within 1 % of the same shape at h/2` (polygon `[[0,0],[6,0],[6,4],[3.5,4],[3.5,7],[0,7]]`).
  - `cellSize`: area 20 → 0.06, 50 → about 0.0913, 200 → 0.12.
- [ ] **Step 2: Run** `node --test components/floorplan/cards/lib/modes.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Cells whose centre is inside any polygon (reuse `pointInPolygon` from `lib/geometry.js`). Neumann 5-point Laplacian `L` (degree on the diagonal, −1 per inside neighbour, ÷h²). Eigenpairs of the smallest eigenvalues by **Lanczos on (L + σI)⁻¹**, σ = 1e-3, full reorthogonalisation, applied through a **banded Cholesky** of `L + σI` (cells ordered along the grid's shorter axis so the bandwidth is the shorter side in cells); Ritz values from the tridiagonal matrix by the implicit QL algorithm (tql2), Ritz vectors kept when the residual `‖Lv − λv‖ < 1e-6·λ_max`; iterate in blocks of 40 Lanczos steps until the converged pair with the largest f passes `fMax`. `f = c·√λ / 2π`.
- [ ] **Step 4: Run the test.** Expected: PASS, the file's tests under 10 s.
- [ ] **Step 5: Commit** `floorplan: room modes of any floor shape (grid, banded Cholesky, Lanczos)`.

### Task 2: 3D modes, couplings and decay times

**Files:**
- Modify: `components/floorplan/cards/lib/modes.js`
- Test: `components/floorplan/cards/lib/modes.test.mjs`

**Interfaces:**
- Consumes: `spaceGrid`, `modes2d` (Task 1).
- Produces:
  - `roomModes(space: {polygons, ceiling?: number, speakers: {x,y,z?}[], boards: {key,x,y,z?}[]}, opts: {fMax=250, height=1.0, c=343}) -> {grid, modes: Mode[], volume, surface}`
  - `Mode = {i: number, f: number, n2d: number /* index into modes2d */, nz: number, atBoards: Map<key, number>, atSpeakers: number[], couple: number, decay: number, decaySource: "estimated" | "measured"}`
  - `sampleMode(room, mode, x, y, z) -> number` (bilinear on the 2D shape × `cos(nz π z / H)`)
  - `applyDecays(room, measured: {octaves: Map<hz, T20>, modes: Map<f, T>}) -> void` (sets `decay`, `decaySource`)

- [ ] **Step 1: Write the failing tests**
  - `box 4 × 5 × 2.5 includes the ceiling mode at 68.6 Hz and the (1,0,1) at √(42.9²+68.6²)`.
  - `two rooms of one open space give one set; the same rooms without the group give two` (calls through `soundSpaces` inputs as the card builds them).
  - `couple is the mean of the shape at the speakers; with no speakers every couple is 1`.
  - `estimated decay from Sabine: a 60 m³ box with default absorption gives 0.4–0.9 s at 63 Hz`; `applyDecays` with a measured 125 Hz octave T20 of 0.42 s sets every mode in 88–177 Hz to 0.42 and `decaySource` "measured"; a per-mode value wins over its octave.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Vertical modes `nz = 0…` while `f ≤ fMax`; default absorption per octave 31.5–250 Hz `[0.10, 0.12, 0.15, 0.18, 0.22]` (inference, a furnished living room; listed as a constant with this comment), Sabine `T = 0.161·V / (S·ᾱ)`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `floorplan: 3D room modes, speaker coupling, estimated and measured decays`.

### Task 3: The worker and the cache

**Files:**
- Create: `components/floorplan/cards/lib/modes-worker.js`, `components/floorplan/cards/lib/modes-cache.js`
- Test: `components/floorplan/cards/lib/modes-cache.test.mjs`

**Interfaces:**
- Consumes: `roomModes` (Task 2).
- Produces:
  - `modesKey(space, opts) -> string` (SHA-256 hex of the polygons rounded to 1 mm, `ceiling`, `h`, `fMax`, `height`, speakers and boards rounded to 1 cm, and a `SOLVER_VERSION` constant)
  - `loadModes(space, opts, {worker?: () => Worker, store?: Store}) -> Promise<Room>`; a newer call for the same card cancels the older (its promise rejects with `AbortError`).
  - `Store = {get(key), put(key, value)}`; `idbStore()` wraps IndexedDB database `domosenso-floorplan`, store `modes`; any failure makes it a no-op store.
  - Worker protocol: `postMessage({key, space, opts})` → `{key, room}` with shapes as transferable `Float32Array`s.

- [ ] **Step 1: Write the failing tests**
  - `key changes with a moved wall, the ceiling, fMax, height or a moved speaker; not with an unrelated room`.
  - `a stored room is returned without calling the worker`.
  - `a throwing store still resolves by computing` (Review Focus: no IndexedDB).
  - `a second call aborts the first; the first's result is never returned` (Review Focus: plan edited mid-compute).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** In node tests the worker is a fake running `roomModes` in-process.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `floorplan: room modes computed in a worker and cached per plan`.

### Task 4: The drive (thirds) and the fit (fine bass)

**Files:**
- Create: `components/floorplan/cards/lib/modes-drive.js`
- Test: `components/floorplan/cards/lib/modes-drive.test.mjs`

**Interfaces:**
- Consumes: `Room`, `Mode` (Task 2).
- Produces:
  - `parseBass(view: DataView, offset: number) -> {tsf: bigint, refDb: number, mag: Float32Array /* dB, 170 */, phase: Float32Array /* rad, 170 */}`: the type-2 payload of SPEC-082 Amendment 3 (after the transport's header).
  - `shareThirds(room, thirdsDb: Float32Array /* 31, dB SPL */) -> Float32Array /* per mode, energy */`
  - `fitBass(room, frames: Map<boardKey, Bass>) -> {energy: Float32Array, sign: Int8Array, residual: number} | null` (null under 3 boards)
  - `class ModeDrive { constructor(room); update(dtS, {thirds?, fastThirds?, fit?}) -> {amp: Float32Array /* 0..1 per mode */, lead: number, source: "fine" | "thirds"} }`
  - `FrameSource = {subscribe(type: 2 | 3, cb: (grid: bigint, frames: Map<boardKey, DataView>) => void) -> () => void}`

- [ ] **Step 1: Write the failing tests**
  - `parseBass reads a packed frame: refDb, u8 0.5 dB steps, i8 phase 360/256°, the TSF`.
  - `shareThirds keeps each third's energy (sum over its modes equals the third's energy within 1e-6)`.
  - `fitBass recovers amplitudes within 1 dB and every sign from 3, 4 and 5 synthetic boards with −30 dB noise`; returns `null` with 2 boards (Review Focus).
  - `after the drive stops a mode falls 60 dB in its decay time ±5 %`; `a +10 dB step on fastThirds raises the lead mode's amp within one update`.
  - `a board that goes unavailable: the next update uses thirds and source is "thirds"; fine amplitudes do not outlive one decay time` (Review Focus).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Fit per bin k: modes with `|f_k − f_m| ≤ 1.1/T_m`, at most the 4 with the largest coupling; solve `(AᴴA + λI) a = Aᴴp + λ·a₀`, `A[b][m] = φ_m(board b)`, `a₀` the coupling-scaled prior, `λ = 0.1·trace(AᴴA)/M`; mode energy = Σ over its bins `|a|²`; sign from the bin of largest `|a|`. Shown amplitude = (fit or share) normalised per third × that third's fast level from `fastThirds`; release by `exp(−6.9·dt/T)`; attack 30 ms.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `floorplan: modes driven by thirds or fitted to the boards' fine bass`.

### Task 5: The three looks

**Files:**
- Create: `components/floorplan/cards/lib/modes-looks.js`
- Test: `components/floorplan/cards/lib/modes-looks.test.mjs`

**Interfaces:**
- Consumes: `Room`, `sampleMode` (Task 2); drive output `{amp, lead, source}` (Task 4).
- Produces:
  - `fieldRaster(room, amp, signs, {width, height, rotate: boolean}) -> {P: Float32Array, GX: Float32Array, GY: Float32Array, inside: Uint8Array, lead: Float32Array}`
  - `paintRelief(ctx, raster, palette, glow)`, `paintWind(ctx, raster, state, dt, palette)`, `paintWater(gl | null, raster, t, palette) -> boolean` (false when WebGL is missing: the caller paints relief)
  - `PALETTES = {relief: {ground: "#0D0F10", mid: "#3B4648", light: "#EDE3CC", accent: "#E07A3F"}, water: {deep: "#03161b", light: "#c9fff4", accent: "#f0c27a"}, wind: {ground: "#0e1116", streak: "#e2e8ee", accent: "#E07A3F"}}`
  - `pickLook(config, {webgl: boolean, reduce: boolean}) -> "relief" | "water" | "wind"`

- [ ] **Step 1: Write the failing tests**
  - `no NaN in the raster for a silent room, an empty space and a space without speakers`.
  - `relief's mean luminance over a simulated 60 s programme (124 BPM, kicks) changes by more than 10 % at most 3 times in any second` (and the same for wind's trail buffer).
  - `pickLook: unknown → relief; water without WebGL → relief; reduce → relief`.
  - `relief normals come from GX/GY: a pure (1,0) mode gives ridges with no step larger than one ramp level between neighbouring pixels`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** from the prototype (`relief`: tanh(0.9·P) heights, light from the top left, quiet lines `exp(−(φ_lead/0.05)²)` in the accent × glow; `wind`: particles advected by `∇P`, trails faded with `destination-out` at `1 − e^(−dt/1.1)`; `water`: a fragment shader with the 4-iteration caustic, coordinates displaced by `0.035·∇P`, brightness `× (0.65 + 0.75·min(1, 2|P|))`, idle swell ≤ 0.06).
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `floorplan: relief, water and wind looks for the modes map`.

### Task 6: The `modes` map in the floorplan card

**Files:**
- Modify: `components/floorplan/cards/lib/sound.js` (`SOUND.modes`), `components/floorplan/cards/floorplan-card.js`, `components/floorplan/translations/{en,de,pl}.json`, `docs/COMPATIBILITY.md`, `components/floorplan/README.md`
- Test: `components/floorplan/cards/floorplan-card.test.mjs`

**Interfaces:**
- Consumes: Tasks 3–5; `soundSpaces` and the card's sensor readings (`_soundReadings`).
- Produces:
  - `SOUND.modes = {weights: ZERO, lo: 30, hi: 100, unit: "dB", modes: true, hostOnly: true}`
  - card config keys `sound_modes_look`, `sound_modes_height`, `sound_modes_fmax` (added to `SOUND_KEYS`), and `frame_source` (a `FrameSource`, set by a host as a property, not JSON)
  - event `floorplan-modes` (bubbles, composed) with `detail = {lead: {f, note: string|null, third: number, index: number, decay: number, decaySource, left: number}, ticks: {f, amp}[], source: "fine"|"thirds", poorFit: boolean /* fit residual above 0.5 of the bins' energy */, quietLines: boolean}`, at most 10 per second

- [ ] **Step 1: Write the failing tests**
  - `sound_map: modes is accepted from a host and not offered among the card's map chips`.
  - `soundKeys includes the three modes keys`; `an unknown look paints relief`; `fmax 400 is clamped to 300`.
  - `with a fake FrameSource the event says source "fine"; without, "thirds" and note null`.
  - `a plan without speakers paints and emits without NaN` (Review Focus).
- [ ] **Step 2: Run** `node --test components/floorplan/cards/floorplan-card.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** `_paintSound` branches on `scale.modes` to `_paintModes()`, which loads modes per space through `loadModes`, runs `ModeDrive` on `_soundReadings`' newest frames, paints the chosen look into the sound layer (clipped to the space, cabinets and board rings only) and emits the event. Decays: `applyDecays` from `sensor.<device>_reverberation`'s `bands` attribute and from type-3 frames when a `frame_source` is set. The legend line names the lead tone (note or third). Translations: map name en "Room modes", de "Raummoden", pl "Mody pokoju"; looks en "Relief / Water light / Wind", de "Relief / Wasserlicht / Wind", pl "Rzeźba / Światło wody / Wiatr".
- [ ] **Step 4: Run** the card's tests and `node --test 'components/floorplan/**/*.test.mjs'`. Expected: PASS, including `no-literals`.
- [ ] **Step 5: Commit** `floorplan: the modes map (host-only), its keys and its event`.

### Task 7: The media screen's Modes and its panel

**Files:**
- Modify: `components/media-screen/cards/media-screen-deck.js` (`SOUND_MAP_IDS`, `_soundConfig`), `components/media-screen/cards/media-screen-views.js` (the panel), `components/media-screen/templates/package.yaml.j2` (the `sound_map` option `Modes`, a new `input_select.<prefix>_sound_modes_look`: Relief | Water | Wind), `components/media-screen/templates/media-screen-settings.lang.yaml.j2`, `components/media-screen/component.yaml` (provides), `components/media-screen/translations/{en,de,pl}.json`
- Test: `components/media-screen/cards/*.test.mjs`, `tests/test_media_screen_render.py` (or the component's render test)

**Interfaces:**
- Consumes: the `floorplan-modes` event and config keys (Task 6).
- Produces: `modesPanel(detail, lang, decimal) -> HTMLElement content` with the panel's lines; `input_select.<prefix>_sound_modes_look` (`additive-only`).

- [ ] **Step 1: Write the failing tests**
  - `the Modes option maps to sound_map "modes" and passes sound_modes_look`.
  - `panel with fine source: "G2", "97,0 Hz", "14. ton własny pomieszczenia", "wybrzmiewa jeszcze 0,6 s", "na pomarańczowych liniach G2 prawie nie słychać"` (pl), with the en and de equivalents; `"(szacowany)"` when the decay is estimated.
  - `panel with thirds: "bas około 100 Hz", no note anywhere`.
  - `poorFit adds "model słabo tu pasuje" (en "the model fits poorly here")`.
  - `the panel ticks span 20 Hz to fmax on a log axis; the lead in the accent`.
  - Render: the package has the new helper and option; the settings dashboard shows the look's tile only with `sound_area`.
- [ ] **Step 2: Run** the component's node tests and its pytest render test. Expected: FAIL.
- [ ] **Step 3: Implement** the panel in the Sound map view's right column on the `bar-1920x720` class (note 240 px, frequency 54 px, lines 34 px, the tick strip 780 px wide), only when `sound_map` is `modes`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `media-screen: Room modes on the Sound map view, its look helper and readout panel`.

### Task 8: Green, then the home's test instance

**Files:** none new; the home's dev render.

- [ ] **Step 1:** `tools/check-all.sh` in the catalog worktree. Expected: every step passes.
- [ ] **Step 2:** In the home repository: `render floorplan media-screen --catalog-dev /Users/docere/Dev/domosenso/.worktrees/sound-map-live`, `snapshot production`, `deploy production --plan`; show the plan and **wait for the owner's typed go-ahead** before `--apply --allow-dirty --confirm <hash>`, then reload the kiosk and `verify`.
- [ ] **Step 3:** On the media screen's PC: the solver's time (worker message timestamps) and the frame time per look over 60 s (DevTools tunnel, read-only), against the spec's budgets; a night look from the sofa with the owner. Record the numbers in the spec's Tests section as measured.
- [ ] **Step 4: Commit** the measured numbers.
