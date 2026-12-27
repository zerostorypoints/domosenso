# Local catalog demo

For the short human review path, start with [Preview a PR before accepting it](STAGING_QUICKSTART.md).

The catalog demo runs the real Ramka package and cards from the current worktree against a
fictional Home Assistant Container. It needs no home repository, production token, cloud login,
radio or physical device. It is separate from a private home's existing staging target.

## Prepare once

Use Python satisfying `pyproject.toml`, uv, Docker and Node 22 or later. Install the repository's
Python dependencies. The browser harness uses the existing website's Playwright dependency:

```sh
uv sync --frozen      # Python 3.14 as in CI (.python-version); 3.15 has no fast YAML parser yet
npm ci
npm ci --prefix website
cd website
npx playwright install --with-deps chromium
```

Return to the repository root. Pull the pinned image **before** starting the isolated runtime:

```sh
docker pull homeassistant/home-assistant:2026.9.2
```

The launcher never pulls an image or installs HA requirements at runtime. Missing Docker,
the pinned image, browser dependencies or Chromium is a failure, never a passing full check.

## Run and inspect

Run from this catalog checkout:

```sh
uv run tools/dev-home.py up --name review
uv run tools/dev-home.py status --name review
uv run tools/dev-home.py scenario morning --name review
uv run tools/dev-home.py check --name review
uv run tools/dev-home.py down --name review
uv run tools/dev-home.py up --name review
uv run tools/dev-home.py reset --name review --confirm review
```

`up` prints the loopback URL, pinned image/version, source commit and dirty status.
For interactive login, read the generated username/password from its printed `login_file` path.
That private file has mode 0600; API/browser tokens are also kept locally and refreshed on expiry. By default the OS
allocates a free port; `up --name review --port 18321` requests one explicitly. An occupied port
fails without stopping its owner. A stopped instance reuses its port, refreshes rendered files
from this worktree and preserves HA's `.storage` and recorder. Running `up` on an already running
instance leaves that render in place; use `down` then `up` after changing catalog code.

The instance identity combines the canonical checkout path with a validated name. Names are
1–32 lowercase letters, digits or hyphens, starting with a letter. All runtime files, authentication,
screenshots and reports are under ignored `.domosenso/dev/<identity>/`. These files are disposable
and must not be committed. A checkout-wide lifecycle lock prevents conflicting operations in the
same worktree. Different worktrees and named instances have separate resources and ports.

`down` stops HA and its UI relay, preserving state for restart tests. `reset` requires the exact
name and deletes only that generated instance and its labelled Docker resources. Ownership-marker,
label or symlink mismatches stop the operation. There are no production-target, token-import,
home-input or remote-URL options.

### Screenshots for a pull request

A pull request that changes what a person sees (a card, a dashboard, a settings page, a website
page) carries screenshots of each changed screen in its description (the PR template asks), at the target device's size
(phone 390×844, the Ramka's tablet 1100×720, desktop 1440×1000), light and dark where both exist.
They come from this fictional demo, never from a real home (AGENTS.md, Privacy). Push the images to
a branch `pr-evidence/<PR number>` that is never merged, so they stay out of `main`'s history, and
link them at that branch's commit. Name a screen the demo cannot show (hardware, a HACS plugin) as
not shown, with the reason.

The demo also installs Pocket (the phone view) and the climate-air thresholds it reads, from the
demo home's shared inputs (`examples/demo-home/home.inputs.yaml`), as dashboards
`dashboard-pocket-<lang>`, and the floorplan card with a fictional plan
(`examples/demo-home/floorplan.json`: four rooms, three access points, walls, openings and Wi-Fi
readings), pushed to the `floorplan` dashboard with an HA area per room on every `up`; Pocket's
floor plan and Wi-Fi survey pages (`#/wifi-survey`) read it. Take the images from a running demo with the website's Playwright:

```sh
node tools/dev_home/screenshots.mjs --name review --out .domosenso/shots \
  --routes "home:#/,climate:#/climate" [--dark] [--click "Inside"]
```

`--dashboard` picks another dashboard (default `dashboard-pocket-en/home`), `--width`/`--height`
another device size. `--theme default` shows Home Assistant's own theme (light, or dark with `--dark`)
instead of the server default the Ramka sets (`ramka-dark`). `--steps` clicks, hovers or taps elements
by CSS selector before the shot, inside a card's shadow DOM too, for a map, a tooltip or an edit panel:

```sh
node tools/dev_home/screenshots.mjs --name review --out .domosenso/shots --dashboard floorplan/0 \
  --routes "links:#" --width 1440 --height 1000 --theme default \
  --steps 'click=floorplan-card [data-layer="other"];;click=floorplan-card [data-map="traffic_links"]'
```

A marker's box includes its label: hover its shape (`g.marker[data-key="…"] > :first-child`). `node tools/dev_home/phone_audit.mjs --name review` checks a phone dashboard at eight sizes
(compact Android to iPhone Pro Max, landscape, 130 % zoom): sideways scroll, targets under 44 px, cut
text, words split over lines; it ends with `ok` or `FAIL <n> findings` (Pocket's DESIGN.md, section 12). The floor plan's network traffic (SPEC-047) reads a fictional
mesh router, `examples/demo-home/custom_components/tplink_deco`: it registers the three access points and
eight clients (MACs `02:00:…`) under the platform the card's rules name, with a config entry so they have
devices, and polls every 30 s; the demo integration's own config entry adds one streamer as two devices
(Cast-like with the MAC, DLNA-like placed on the plan) for the "Same device as …?" suggestion. Everything
else the demo sets as states without the entity registry and without HA areas, so a
screen that finds devices by area (Pocket's area pages, Controls' Status) shows only what the home
inputs name; kiosk-mode is not installed, so HA's header stays above a phone view.

## Isolation and synthetic boundaries

HA has exactly one Docker **internal** network, no published port and no default route. It has
one writable mount: its own generated `/config`. It has no device mounts, extra capabilities,
host networking or real home data. Automatic discovery and default/cloud integrations are not
configured. Ramka's photo helper scripts operate only on generated media inside the container.

Docker does not publish ports from internal networks. A small Python TCP relay using the same
pinned HA image publishes `127.0.0.1:<port>` on a separate UI bridge and connects to the HA network.
Its only destination is that HA container's fixed internal address, port 8123. It has a read-only
root filesystem and script mount, no capabilities, no secrets and IP forwarding disabled. It
passes HTTP/WebSocket bytes unchanged; it implements neither CONNECT nor a forward proxy. The UI
bridge is an ingress transport, not an additional network on HA. This is an isolation boundary
for the generated HA workload; it is not a sandbox against someone with local Docker access.

The demo integration owns fictional light/media/weather/calendar entities and records notify,
cover, lock and scene actions. Light and media services change synthetic entities. Weather uses
a real `WeatherEntity`, daily forecasts and HA's forecast subscription protocol. Calendar serves
relative-date fictional events. Other upstream sensor/plant/contact values come from the existing
fixture. Ramka helpers, templates, automations, scripts and cards run unchanged. Tablet wake/sleep
notifications are recorded intentions; no physical screen action is claimed. There is no radio,
firmware, hardware or speaker streaming emulation. The one history is the media screen's (SPEC-068):
two weeks of fictional hourly statistics of its listening totals, room level and hearing dose, imported
at start (`custom_components/domosenso_demo/listening.py`), for Pocket's Week and Sound views. The demo
also renders media-screen's package (its helpers and `sensor.living_room_media_listening`) without
registering its screen dashboard.

All eight IDs in `scenes/` are supported: `away`, `evening`, `home`, `morning`, `night`, `rain`,
`sun`, `wind`. Applying one merges its upstream state/attribute overrides over the existing baseline,
then requests its Ramka mode/page through registered helper services. Derived Ramka entities still
come from the real package. A scene's `time` is descriptive: it does not change HA's clock or replay
an entire day. Fictional calendar entries are relative to today. The full catalog's other component
integrations and unrelated scene automations are outside this initial Ramka demo.

## Checks and evidence

```sh
uv run pytest -q tests/test_dev_home.py
uv run tools/dev-home.py check --name review --runtime-only
uv run tools/dev_home/ci.py --runtime-only
uv run tools/dev_home/ci.py
```

`check` needs an already running named instance. It verifies generated HA configuration using the
existing error parser, registered service effects, all existing scene upstream states, internal
network ownership, rejected egress to a controlled live test endpoint, two simultaneous instances,
helper persistence after restart, and reset isolation. The positive network control runs on the
separate UI bridge; HA's request to that endpoint must fail, and HA must have no default route.
It never probes a household device or external internet host. Config checks and readiness have
bounded timeouts. The startup reconciliation observation waits 60 seconds.

The full check additionally drives the **actual HA frontend** in Chromium at 1440×1000 desktop
and the declared 1100×720 tablet viewport, in en/de/pl. It verifies the real cards, forecast, a
light-toggle click and calendar, and leaves a page open across an HA restart. A demo-only
`weather_delay` setting delays the synthetic weather entity for 20 seconds in that restart test;
the generated configuration is restored afterwards. The browser must reconnect without a page
reload and operate the light again; a fresh page must receive the ready forecast. Native HA
navigation remains visible; kiosk-mode and a physical Companion app are not installed or tested.
Screenshots wait for the launch overlay to disappear. New installations have no historical
statistics yet, so empty historical charts are expected.

`--runtime-only` explicitly reports **browser not run** and does not claim full frontend acceptance.
The repository static/configuration gate and this runtime/browser acceptance are different layers.
`tools/check-all.sh` retains the catalog/configuration and home-staging checks but does not
launch demo; `tools/check-all.sh --local` is a partial local check. Both explicitly state that
demo was skipped. The separate [demo workflow](../.github/workflows/demo.yml) is **opt-in**:

- No `run-demo` PR label: the job reports **Demo skipped / not tested**, without installing
  dependencies, pulling an image or starting Docker.
- Add `run-demo`: the job prepares dependencies and runs full runtime/browser acceptance once.
  New commits, reopening and label changes refresh the decision using the current label set.
  Changing another label while `run-demo` remains present also runs acceptance, so a failed
  enabled run cannot be replaced by a skipped success. Superseded runs are cancelled per PR.
- Remove `run-demo`: the next label event reports skipped. Never remove it merely to hide a
  failure; document why demo no longer applies. Contributors without label rights need a
  maintainer to apply it.
- There is no automatic demo run on pushes to main. Use **Run workflow** (manual dispatch) on
  the selected ref for explicit verification. Local commands above remain available.

In the PR, record `Demo: skip|run`, the reason and, for a run, the relevant scenario and tested
revision/result. Follow [When a pull request needs the demo](#when-a-pull-request-needs-the-demo): select conservatively for actual HA runtime/browser risks
covered by this demo, not routine docs/website changes or as a default checklist item. An
independent reviewer can request it. A skipped result is not a runtime pass; read the job summary
and evidence, not just the green status. Branch protection is managed separately and unchanged.

The CI runner owns a fresh uniquely named instance and removes its containers and networks even
after a check fails. It preserves only allowlisted reports and PNG screenshots in
`.domosenso/dev/<identity>/evidence/`; authentication, generated home config, storage and databases
are excluded from upload. Interactive `check` writes `check.json`, `browser.json`, config-check
output and `screenshots/` in its own runtime directory. The CI workflow uploads the safe evidence
directory only. A report names every failed required check and exits nonzero.

## When a pull request needs the demo

The expensive runtime/browser demo is **off by default**. The implementing agent decides whether
the PR needs it and records `Demo: skip|run`, a concrete reason and, when running, the scenario
and tested revision in the PR's Verification section.

- Add the PR label **`run-demo`** only for a concrete risk covered by the demo: HA startup/restart,
  restored state, component interactions, actual HA cards/reconnect, or changes to demo isolation,
  its runner or CI gating. Use the smallest relevant test first; do not run demo "just in case".
- Skip for website content/layout, docs, photos, catalog descriptions and agent instructions, or
  logic adequately covered by focused tests without a runtime/browser risk. The demo does not
  validate physical hardware or every integration; do not select it for uncovered risks.
- Reassess when scope changes. A reviewer may require the label. While it remains present,
  new commits, reopening and label changes rerun the full demo. Do not remove it to conceal a
  failed applicable check; fix the failure or record why the scenario no longer applies.
- Without the label, CI reports **demo skipped / not tested**. This is not runtime
  acceptance evidence. `framework` and `website` keep their ordinary checks; `tools/check-all.sh`
  no longer launches demo. Run the dedicated demo command locally only when useful, and avoid
  repeating equivalent verification for an unchanged revision merely to complete a checklist.
- `workflow_dispatch` runs demo on a selected ref (including main); there is no
  automatic demo rerun after merge. Read live branch protection separately; do not change it or
  bypass required checks as part of a demo decision. Contributors without label rights ask a
  maintainer to apply `run-demo`.

## Existing component failures

These observations are separate from the launcher's required infrastructure cases. They are not
fixed, silently seeded or counted as component passes here:

- [#51](https://github.com/zerostorypoints/domosenso/issues/51): fresh Ramka tuning helpers start at
  their minimum instead of the documented starting values. Acceptance records all seven values
  before any tuning. Browser test setup then explicitly lengthens controls/off timers and disables
  approach/music switching so UI cases can be inspected predictably; it does not change templates.
- [#52](https://github.com/zerostorypoints/domosenso/issues/52), fixed in ramka 0.10.1: a restored
  `off` mode with radar presence already `on` must reach `ambient` within 90 seconds of a restart
  (`<prefix>_reconcile_after_start`). This is a required case. The fixture exercises the wake case;
  the sleep case waits `off_delay_s` (300 s by default) and is covered by the render tests.
- [#53](https://github.com/zerostorypoints/domosenso/issues/53), fixed in ramka 0.3.1: under the
  delayed-weather restart, the open page must reconnect without a reload, control lights and show
  its four forecast days again; a newly opened page must show them too. These are required browser
  cases. Console errors during the simulated outage are retained in `browser.json`; normal en/de/pl
  cases require no frontend exceptions.

When separately reviewed component fixes land, promote their regression expectations to required
runtime cases. This demo supplies reproducible upstream boundaries, not evidence of hardware or a
private home's staging/production readiness.
