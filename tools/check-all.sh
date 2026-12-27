#!/usr/bin/env bash
# Catalog diagnostics. By default keep going after a failure and exit non-zero if any
# failed:
#   agents_check (AGENTS.md within 32,768 bytes, CLAUDE.md, skills), pytest, npm test,
#   website build + e2e (only when the branch changes website/; skipped under CI and when
#   website/node_modules is missing; one-time: npm ci --prefix website &&
#   (cd website && npx playwright install chromium)),
#   catalog_check --strict,
#   tools/ha-check.sh for every component with a Home Assistant part (ha/, templates/ or
#   artifacts.ha_instance), tools/esphome-check.sh for every component with esphome/,
#   tools/recorder-check.sh (the recorder policy fixture, SPEC-071), home staging and Ramka screen
#   startup runtime acceptance. Demo acceptance is separate opt-in.
#
#   tools/check-all.sh [--local]
# --local excludes runtime, browser and web build checks and never reports a full pass.
#
# pytest runs on every CPU (pytest-xdist). Browser, HA, ESPHome and home staging run
# side by side, CHECK_JOBS at a time (default 4; 1 runs them one by one); each one's output is
# printed as one block once all have finished, in the order below.
#
# Run from the repository root. Needs uv, node >= 22 (npm install once) and docker. Flashes
# nothing and uses only a generated, isolated Home Assistant instance.
set -uo pipefail
mode=full
# In Actions the fast checks and the containers run as two jobs: catalog and containers.
ci_part=
# Internal scheduler hints. A narrowed run must never print the release sentinel.
component=${CHECK_COMPONENT:-}
# Do not pass the selected scope into nested test fixtures or release checks.
unset CHECK_COMPONENT
case "$component" in
  ""|ramka|ramka-ng|ramka-ng-ha|ramka-ng-runner|lights|plants) ;;
  *) echo "unknown check component: $component" >&2; exit 2 ;;
esac
if [ "$#" -gt 0 ]; then
  if [ "$#" -eq 1 ] && [ "$1" = --local ]; then mode=local
  elif [ "$#" -eq 1 ] && [ "${GITHUB_ACTIONS:-}" = true ] && [ "$1" = "--ci-${GITHUB_JOB:-}" ] &&
       [[ "$1" = --ci-catalog || "$1" = --ci-containers ]]; then
    ci_part=$GITHUB_JOB
  else echo "usage: tools/check-all.sh [--local]" >&2; exit 2
  fi
fi
ROOT=$(pwd)
[ -f "$ROOT/tools/catalog_check.py" ] || { echo "run from the repository root" >&2; exit 2; }
# Another session's heavy check on this machine goes first (tools/queue_run.py); CI does not wait.
if [ -z "${DOMOSENSO_QUEUE_HELD:-}${CI:-}" ] && [ "${GITHUB_ACTIONS:-}" != true ] && [ -f tools/queue_run.py ] && command -v python3 >/dev/null; then
  exec env CHECK_COMPONENT="$component" python3 tools/queue_run.py -- "$0" "$@"
fi
JOBS=${CHECK_JOBS:-4}
if ! [[ "$JOBS" =~ ^[1-9][0-9]*$ ]] || ! [ "$JOBS" -gt 0 ] 2>/dev/null; then
  echo "CHECK_JOBS must be a positive integer" >&2
  exit 2
fi
failed=()
queued=()
LOGS=$(mktemp -d "${TMPDIR:-/tmp}/domosenso-check-all.XXXXXX")
trap 'rm -rf "$LOGS"' EXIT

step() {  # $1 = label, rest = command
  local label=$1; shift
  echo "==> $label"
  local start=$SECONDS
  if "$@"; then
    echo "ok   $label"
  else
    echo "FAIL $label"
    failed+=("$label")
    if [ "${CHECK_FAIL_FAST:-0}" = 1 ]; then echo "failed: $label"; exit 1; fi
  fi
  echo "elapsed $((SECONDS - start))s $label"
}

background() {  # $1 = label, rest = command; started once fewer than $JOBS are running
  local label=$1 n=${#queued[@]}; shift
  # Keep shared staging and Ramka configuration checks for consumers.
  if [ -n "$component" ]; then
    case "$label" in
      "ha-check ramka"|"ha-check ramka ("*) ;;
      "lights presence behaviour"|"ha-check lights") [ "$component" = lights ] || return 0 ;;
      "ha-check plants"|"ha-check plants ("*) [ "$component" = plants ] || [ "$component" = ramka ] || return 0 ;;
      "notices hub behaviour") [[ "$component" != lights && "$component" != ramka-ng ]] || return 0 ;;
      "recorder-check "*) [[ "$component" != ramka-ng* ]] || return 0 ;;
      "Ramka startup screen runtime") [[ "$component" = ramka* ]] || return 0 ;;
      "ha-check "*|"esphome-check "*|"BLE reception recorder runtime") return 0 ;;
      # Keep new shared scenarios unless they are explicitly excluded.
    esac
  fi
  while [ "$(jobs -pr | wc -l | tr -d ' ')" -ge "$JOBS" ]; do sleep 0.2; done
  echo "started $label"
  ( start=$SECONDS; "$@" > "$LOGS/$n.log" 2>&1; echo $? > "$LOGS/$n.rc"
    echo "elapsed $((SECONDS - start))s $label" > "$LOGS/$n.time" ) &
  queued+=("$label")
}

collect() {  # waits for every background step, then reports each like step()
  wait
  local n
  for n in "${!queued[@]}"; do
    echo "==> ${queued[$n]}"
    cat "$LOGS/$n.log"
    if [ "$(cat "$LOGS/$n.rc" 2>/dev/null)" = 0 ]; then echo "ok   ${queued[$n]}"
    else echo "FAIL ${queued[$n]}"; failed+=("${queued[$n]}"); fi
    cat "$LOGS/$n.time"
  done
}

ha_image() {  # home staging needs the image present and pulls nothing; ha-check's docker run would
  local image
  image=$(sed -n "s/^IMAGE = '\(.*\)'\$/\1/p" tools/dev_home/runtime.py)
  [ -n "$image" ] || { echo "no IMAGE in tools/dev_home/runtime.py" >&2; return 1; }
  docker image inspect "$image" > /dev/null 2>&1 || docker pull -q "$image"
}

if [ "$ci_part" != containers ]; then
step agents_check uv run tools/agents_check.py
if [[ "$component" = ramka-ng* ]]; then
  step pytest uv run pytest -q -n auto tests/test_ramka_*.py tests/test_assistant_*.py \
    tests/test_catalog_*.py tests/test_render*.py tests/test_docs.py tests/test_ci_scope.py \
    tests/test_release_preflight.py tests/test_check_all.py tests/test_timers.py tests/test_m1_air_demo.py
else
  step pytest uv run pytest -q -n auto
fi
step "website content" uv run tools/export_website.py --check
if [[ "$component" = ramka-ng* ]]; then
  step "Ramka tests" node --test 'components/ramka/**/*.test.mjs' tools/ramka_ng_browser_check.test.mjs tools/ramka_ng_phone_check.test.mjs
else
  step "npm test" npm test --silent
fi
if [ "$mode" = full ] && git diff --name-only origin/main...HEAD 2>/dev/null | grep -q '^website/'; then
  if [ -n "${CI:-}" ]; then
    echo "skip website build+e2e (CI: covered by the website workflow)"
  elif [ ! -d website/node_modules ]; then
    echo "skip website build+e2e (run: npm ci --prefix website && (cd website && npx playwright install chromium))"
  else
    # NEXT_PUBLIC_GOOGLE_ANALYTICS_ID: the e2e analytics spec needs a measurement id at build time
    step "website build" bash -c 'cd website && NEXT_PUBLIC_GOOGLE_ANALYTICS_ID=G-DOMOTEST01 npm run build'
    step "website e2e" bash -c 'cd website && npm run e2e'
  fi
fi
step "catalog_check --strict" uv run tools/catalog_check.py --strict
fi
if [ "$mode" = full ] && [ "$ci_part" != catalog ]; then
# Before the pool: on a fresh machine home staging would start before any ha-check had pulled it.
step "Home Assistant image" ha_image
# Start the two longest scenarios first, sharing the same CHECK_JOBS limit.
background "lights presence behaviour" uv run tools/lights-presence-check.py
# Ramka NG screenshots: only where Chrome is installed (CHROME_BIN, macOS app or PATH).
if [ "$ci_part" = containers ]; then
  echo "Ramka browser coverage is required separately by the framework job"
elif [[ "$component" = ramka-ng || "$component" = ramka-ng-ha ]]; then
  cases=$(python3 -c 'from tools.ci_scope import NG_CASES; print(NG_CASES)') || exit 1
  background "ramka ng browser check" node tools/ramka_ng_browser_check.mjs --out "$LOGS/ramka-ng-shots" --only "$cases"
  background "ramka ng phone check" node tools/ramka_ng_phone_check.mjs --out "$LOGS/ramka-ng-phone" --jobs 3
elif [[ -n "$component" && "$component" != ramka* ]]; then
  echo "skip ramka ng browser check (scope: $component)"
elif [ -f tools/ramka_ng_browser_check.mjs ] && { [ -n "${CHROME_BIN:-}" ] || [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ] || command -v google-chrome >/dev/null || command -v chromium >/dev/null; }; then
  background "ramka ng browser check" node tools/ramka_ng_browser_check.mjs --out "$LOGS/ramka-ng-shots"
  background "ramka ng phone check" node tools/ramka_ng_phone_check.mjs --out "$LOGS/ramka-ng-phone" --jobs 3
elif [ "${GITHUB_ACTIONS:-}" = true ]; then
  echo "FAIL Chrome and the Ramka browser check are required in Actions"
  failed+=("ramka ng browser check")
else
  echo "skip ramka ng browser check (needs Chrome)"
fi
background "home staging runtime" uv run tools/home-staging-check.py
background "notices hub behaviour" uv run tools/notices-hub-check.py
background "Ramka startup screen runtime" tools/check-ramka-startup.sh
background "BLE reception recorder runtime" tools/ble-reception-check.sh
for manifest in components/*/component.yaml; do
  dir=$(dirname "$manifest"); comp=$(basename "$dir")
  if [ -d "$dir/ha" ] || [ -d "$dir/templates" ] || grep -q '^  ha_instance:' "$manifest"; then
    background "ha-check $comp" tools/ha-check.sh "$comp"
  fi
  if [ -d "$dir/esphome" ]; then
    background "esphome-check $comp" tools/esphome-check.sh "$comp"
  fi
done
# plants with a plant in hydroculture: light and temperature only (SPEC-048).
background "ha-check plants (hydroculture)" env INPUTS="$ROOT/tests/fixtures/plants-hydroculture.yaml" tools/ha-check.sh plants
# pocket with the Wi-Fi survey: its package (SPEC-045).
background "ha-check pocket (wifi survey)" env INPUTS="$ROOT/tests/fixtures/pocket-wifi-survey.yaml" tools/ha-check.sh pocket
# ramka 0.2.0: climate, air, plants and photos left out, only the status page (SPEC-011 section 6.2).
background "ha-check ramka (pages left out)" env INPUTS="$ROOT/tests/fixtures/ramka-without-pages.yaml" tools/ha-check.sh ramka
# ramka 0.7.0: plants: discover (SPEC-022).
background "ha-check ramka (plants discover)" env INPUTS="$ROOT/tests/fixtures/ramka-plants-discover.yaml" tools/ha-check.sh ramka
background "ha-check ramka (rooms from the home inputs)" env INPUTS="$ROOT/tests/fixtures/ramka-from-home.yaml" tools/ha-check.sh ramka
background "ha-check ramka (shared thresholds)" env INPUTS="$ROOT/tests/fixtures/ramka-shared-thresholds.yaml" tools/ha-check.sh ramka
# ramka 0.19.0: the air input as two rooms, a page each (SPEC-042).
background "ha-check ramka (air rooms)" env INPUTS="$ROOT/tests/fixtures/ramka-air-rooms.yaml" tools/ha-check.sh ramka
background "recorder-check (SPEC-071 fixture home)" tools/recorder-check.sh
collect
fi
echo "skip demo acceptance (opt-in: run-demo PR label or explicit local demo command)"

echo
if [ ${#failed[@]} -eq 0 ]; then
  if [ -n "$ci_part" ]; then echo "partial checks passed ($ci_part job)"
  elif [ -n "$component" ]; then echo "partial checks passed ($component)"
  elif [ "$mode" = full ]; then echo "all checks passed"
  else echo "partial checks passed (HA/ESPHome not run)"
  fi
  exit 0
fi
printf 'failed: %s\n' "${failed[@]}"
exit 1
