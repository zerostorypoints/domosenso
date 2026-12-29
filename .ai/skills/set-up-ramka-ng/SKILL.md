---
name: set-up-ramka-ng
description: Set up Ramka NG (SPEC-072), the Ramka's second frontend, in a home that runs the Ramka - check what production runs first, add the ng block (screens, placement, room, the wall tablet, an iPad's stand sensor) to the home's ramka inputs, register the dashboards, render, snapshot, deploy --plan, deploy and verify after the human's go-ahead, reload the Ramka, and hand the human the start page of each device. Use when a home wants to try, switch on or add a screen to Ramka NG.
---

# set-up-ramka-ng

Ramka NG is a second frontend of the `ramka` component, next to today's Ramka: Ambient for reading
from a distance, a Dashboard for a person at the screen, on the wall tablet and on an iPad. What it
shows and every setting are in the component's README, "Ramka NG (preview)"; read it first, at the
catalog revision the home will render. Work from the home repository: its `AGENTS.md` names the
catalog, the targets and its own rules, which win over this skill. Commands:
`uv run --project <catalog> domosenso <command>`, written `domosenso <command>`; read the last line,
`ok` or `FAIL <reason>`. Talk to the owner in their language.

First follow [installation inspection](../../../docs/INSTALLATION_INSPECTION.md) for the actual client.
Trace its dashboard and prefix through the loaded entry module, page registrations and local overrides.
Look for an existing catalog variant before adding a screen. Check the mounted page separately when
possible. Compare the candidate with the baseline and preserve unrelated local behavior.

## Rules

- **Reads are free, writes to production need a typed yes**, each time (AGENTS.md, Boundaries):
  `deploy production --apply`, the reload button, a restart, a helper value. Changing the home
  repository on your branch is allowed.
- **Without `ng` nothing changes**, and with it the tablet stays on today's Ramka until someone sets
  its Frontend to Ramka NG. Do not switch the frontend yourself: it is the owner's choice on the
  screen.
- **The household stays in the home repository.** Examples here use the demo home
  (`<catalog>/examples/demo-home/inputs/ramka.yaml`); the home's rooms, devices and entity ids never
  go into the catalog, an issue or a pull request on it.

## 1. Check what production runs

Production may be ahead of the home's `master`: another session may have deployed an unmerged branch
or a dev render.

```bash
git status && git log --oneline -5
domosenso status
domosenso deploy production --plan
```

- `warning target runs a dev render: <n> files (deploy <id>)`, or `change` lines for ramka files
  you did not touch: production runs something this branch does not have. Stop and find out which
  branch (the deploy's id, the stamp on the target's files, the home's open branches); build on it
  or ask the human. Never plan a deploy that would put older files back.
- Where `ng` comes from: a released ramka tag whose `component.yaml` has the `ng` input
  (`domosenso update ramka --to <version>`), or, while NG is unreleased, a catalog checkout of the NG
  branch (`render ramka --catalog-dev <catalog checkout>`, stamped `-dirty`; `deploy production`
  takes it only with `--allow-dirty` and the human's yes). Ask which, if the home's `AGENTS.md` does
  not say. A fresh worktree of the home may lack `.domosenso/dev-render.json`: copy it from the
  worktree that made the running dev render before planning.

## 2. Add the `ng` block

In `domosenso/ramka.inputs.yaml`, one item per screen:

```yaml
ng:
  enabled: true
  screens:
    - {id: wall, label: Living room wall, placement: far, room: living_room, tablet: true}
    - {id: ipad, label: iPad, placement: hand, room: living_room, stand: sensor.ipad_battery_state}
```

- `id`: a slug, unique; it becomes the view's path and the helpers' names
  (`<prefix>_ng_<id>_*`). Short and lasting: a renamed id is a new screen.
- `placement`: `far` for a wall tablet across the room, `near` for one by the sofa, `hand` for an
  iPad or a phone. Suggest from what the owner says; ask when unsure.
- `room`: an `id` of the home's rooms (the home inputs file that `home_inputs:` in `domosenso.yaml`
  names). Read the ids from it; ask which room each screen is in. The render refuses an unknown one.
- `tablet: true`: on the wall tablet's screen only, the one the package already drives (radar, wake,
  brightness). At most one screen. List it first: the tablet's start page opens the first screen.
- `stand`: for a handheld, the iOS Companion app's battery state sensor of that device
  (`sensor.<device>_battery_state`, states `Charging`, `Full`, `Not Charging`). Find it read-only in
  the snapshot or the states, on the device the owner names; confirm it with them. Leave it out when
  there is none: *Back to Ambient* then uses a time.

The pages Energy and Appliances are switched on by inputs of their own (`energy`, `appliances`, ...) once their components
are in the home: skill `set-up-energy`. A tablet without a radar takes the stand-in
`<catalog>/examples/home-template/packages/home_ramka_no_radar.yaml`.

Full-screen weather is switched on by `weather_widget` on a screen (`components/ramka/README.md`, "Full-screen weather"). Settle
these with the owner; each changes what they see:

- **`background`**: without it the rain radar has no map, only rain and town names on an empty card. Never call that view a map
  when it is left out. Offer to draw the map (`<catalog>/tools/radar_map.py`) and show the picture.
- **`zoom`**: how much country both maps show. The map needs 2 to 5 (the default is 1): start with 2.5, show the rain and the clouds
  after the first render and adjust. A close crop turns the clouds into blocks on a large screen. A new zoom needs a new picture.
- **The point**: a town centre or the home. The weather services see the area, and a map drawn for the point can be opened
  without a login.

## 3. Register the dashboards

The catalog does not render `configuration.yaml`. Under `lovelace: dashboards:`, per language the
home renders, the four Ramka dashboards (the README's "Registering the dashboards", "Settings page"
and "Preview dashboard" have the entries):

| url path | file | for |
|---|---|---|
| `ramka-ng-<lang>` | `dashboards/ramka-ng.<lang>.yaml` | every user; the screens |
| `ramka-start-<lang>` | `dashboards/ramka-start.<lang>.yaml` | every user; each screen's start page |
| `ramka-settings` (or the home's `settings_paths`) | `dashboards/ramka-settings.<lang>.yaml` | admins; has the Ramka NG page |
| `ramka-preview` (or the home's `preview_paths`) | `dashboards/ramka-preview.<lang>.yaml` | admins; has a view per screen |

A home that runs the Ramka usually has the last two. The url paths of the first two are fixed: the
start card and the reload use them, with the language even for `en`. If the home's `configuration.yaml`
is in the repository and the deploy carries it, edit it there; otherwise give the human the entries to
add on the target. A change to `configuration.yaml` needs a restart, which the deploy does.

## 4. Render and check

```bash
domosenso render ramka                      # or: render ramka --catalog-dev <catalog checkout>
domosenso status
```

`render` ends `ok` (a `FAIL` names the bad `ng` field). `status` shows no
`missing-dashboard-entry` for `ramka-ng`, `ramka-start`, `ramka-settings` or `ramka-preview` and no
`unclassified` file. Read the diff: new `dashboards/ramka-ng.*` and `ramka-start.*`, the package's
`_ng_` helpers, automations and `sensor.<prefix>_attention`, a Ramka NG page on the settings
dashboard, NG views on the preview, `reload_path` on today's corner-taps card. Commit on the branch.

## 5. Snapshot, plan, go-ahead, deploy, verify

```bash
domosenso snapshot production --out .domosenso/snap/before-ramka-ng.json
domosenso deploy production --plan
```

Show the human the plan's lines (`add`, `change`, `resource`, `restart: yes`, the `hash`) and say in
a few lines what it does: new helpers and dashboards, nothing changes on the tablet until its
Frontend is switched. **Wait for a clear yes typed in this session.** Then:

```bash
domosenso deploy production --apply --confirm <hash>          # --allow-dirty too for a dev render
domosenso verify production --baseline .domosenso/snap/before-ramka-ng.json
```

The new `_ng_` entities, `sensor.<prefix>_attention` and the dashboards are expected additions;
report anything else `verify` lists. Verify again after 10 minutes, as the home's `AGENTS.md` says.
After the restart the seed automation gives each screen's helpers their first values once: check that
`input_boolean.<prefix>_ng_seeded` is `on`.

## 6. Reload the Ramka

Once the tablet has reconnected after the restart (its Companion sensors update again), press
`input_button.<prefix>_reload`: a write, so with the human's yes, unless the home's own rules give it
standing. A press before the tablet reconnects is lost.

## 7. Hand over the manual steps

Tell the human, for each screen, what only they can do (nothing writes these):

- **The wall tablet** (Android, Companion or the Frame app): as the kiosk user, set that user's
  default dashboard to *Ramka start* (`ramka-start-<lang>`). The tablet keeps showing today's Ramka.
- **Trying Ramka NG on the tablet**: on the tablet, Settings → Frontend → Ramka NG, or on the
  settings dashboard's Ramka NG page, the tablet's *Frontend* row. The page reloads through its start
  page. Going back is the same setting; today's Ramka has no switch of its own.
- **An iPad**: open `/ramka-ng-<lang>/<screen>` in Safari, Share → Add to Home Screen; make Ramka NG
  the iPad's default dashboard (Profile → Dashboard); in the app, Settings → This device → *Open this
  screen on this device*.
- **Each screen's settings** (placement, back to Ambient, approach, Controls' devices, rotation,
  theme, look, typeface) are on its Settings page; the first values are in the README.
- `?disable_km` on the URL shows Home Assistant's header; the preview dashboard's `ng-<screen>` views
  show each screen without moving the real one.

When they report a problem, the README's "Troubleshooting" has the usual ones: the helpers-missing
notice, a device opening another screen (This device → Forget), the start page sending to today's
Ramka while Home Assistant is still starting.

## Adding a screen later

Add its item to `ng.screens`, render, plan, deploy with the go-ahead as above, then press its
**Reset** on the settings dashboard's Ramka NG page once: the seed ran already, so a new screen's
helpers have no first values until then.
