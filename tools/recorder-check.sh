#!/usr/bin/env bash
# SPEC-071: render tests/fixtures/recorder-home's recorder policy and run Home Assistant's check_config
# on it, in the HA container image: the rendered package must load, with the fixture's retention and
# every exclusion as written.
#
#   tools/recorder-check.sh
#
# Run from the repository root. Needs docker and uv. Talks to no Home Assistant instance.
set -euo pipefail
HA_VERSION=${HA_VERSION:-2026.12.2}
ROOT=$(pwd)
[ -f "$ROOT/tests/fixtures/recorder-home/domosenso.yaml" ] || { echo "run from the repository root" >&2; exit 2; }
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp -R "$ROOT/tests/fixtures/recorder-home" "$WORK/home"
git init -q "$WORK/home"
uv run --project "$ROOT" domosenso --home "$WORK/home" render
out=$(docker run --rm -v "$WORK/home/home-assistant:/config" "ghcr.io/home-assistant/home-assistant:$HA_VERSION" \
  python -m homeassistant --script check_config -c /config --info recorder 2>&1 | sed 's/\x1b\[[0-9;]*m//g')
echo "$out"
grep -q '^Successful config' <<<"$out" || { echo "FAIL check_config" >&2; exit 1; }
for want in 'purge_keep_days: 400' 'commit_interval: 5' '- sensor.\*_g?_move_energy' '- sensor.photo_frame_name' '- media_player'; do
  grep -q -- "$want" <<<"$out" || { echo "FAIL recorder config lacks: $want" >&2; exit 1; }
done
echo "recorder package loads in Home Assistant $HA_VERSION"
