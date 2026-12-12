#!/usr/bin/env bash
# Exercise HA setup and native storage in independent, isolated HA processes.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
IMAGE="${HA_IMAGE:-homeassistant/home-assistant:2026.12.2}"
runtime=$(mktemp -d "${TMPDIR:-/tmp}/domosenso-ble-reception-check.XXXXXX")
trap 'rm -rf "$runtime"' EXIT
for stage in start resume collision failed_read private_rotation failed_write remove; do
  config="$runtime/live"
  if [ "$stage" != start ] && [ "$stage" != resume ]; then config="$runtime/$stage"; fi
  if [ ! -d "$config" ]; then
    mkdir -p "$config"
    cp -R "$ROOT/components/ble-reception/custom_components" "$config/"
  fi
  docker run --rm --network none --user "$(id -u):$(id -g)" --entrypoint python \
    -v "$config:/config" -v "$ROOT/tests/fixtures/ble_reception/runtime.py:/probe.py:ro" \
    "$IMAGE" /probe.py "$stage"
done
