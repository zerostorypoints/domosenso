#!/usr/bin/env bash
# Run Home Assistant's check_config against a component, in the HA container image, on a fresh
# home: a minimal configuration.yaml, the component's blueprints, what tools/domosenso_install.py
# copies (cards under www/domosenso/<id>/<version>/, artifacts.shell into shell/, artifacts.themes
# into themes/, loaded through frontend: themes:), the demo home's instance file
# (artifacts.ha_instance in component.yaml) and, for a component with templates/, what
# tools/domosenso_render.py writes from examples/demo-home/inputs/<component>.yaml: packages go to
# packages/<component>[_<name>].yaml, every <name>.<lang>.yaml becomes a YAML dashboard.
#
#   tools/ha-check.sh <component>
#   INPUTS=<inputs.yaml> tools/ha-check.sh <component>   # other inputs than the demo home's
#   HOME_INPUTS=<home.inputs.yaml> likewise for the shared home inputs (default: the demo home's)
#
# Run from the repository root. Needs docker. Talks to no Home Assistant instance. Exits non-zero
# when the fresh home has an error.
#
# check_config counts an invalid template-blueprint instance as an error, but an invalid
# automation-blueprint instance only as a log line ("Blueprint ... generated invalid automation"),
# with exit code 0 even under --fail-on-warnings (HA 2026.9.2). Those lines are counted by
# tools/check_config_parse.py, which `domosenso deploy` uses too.
set -euo pipefail
shopt -s nullglob
COMP=${1:?component id}
HA_VERSION=${HA_VERSION:-2026.12.2}
ROOT=$(pwd)
SRC=$ROOT/components/$COMP
# Other inputs get their own work dir: check-all runs a component's variants side by side.
VARIANT=${INPUTS:+-$(basename "$INPUTS" .yaml)}
INPUTS=${INPUTS:-$ROOT/examples/demo-home/inputs/$COMP.yaml}
# One work dir per checkout: git worktrees run checks side by side and must not share it.
ROOT_ID=$(printf %s "$ROOT" | { shasum -a 256 2>/dev/null || sha256sum; } | cut -c1-8)
WORK=${TMPDIR:-/tmp}/domosenso-ha-check/$ROOT_ID/$COMP$VARIANT
rm -rf "$WORK"; mkdir -p "$WORK"
[ -f "$SRC/component.yaml" ] || { echo "no component $COMP" >&2; exit 2; }

# artifacts.ha_instance, a path from the repository root (one line in the manifest).
HA_INSTANCE=$(sed -n 's/^  ha_instance: *\([^ #]*\).*/\1/p' "$SRC/component.yaml")
# Assistant bindings are compiler input, never a Home Assistant package.
ASSISTANT_BINDINGS=$(uv run --project "$ROOT" python -c '
import sys, yaml
data = yaml.safe_load(open(sys.argv[1]))
for key in ("assistant", "assistant_actions"):
 print((data.get(key) or {}).get("bindings", "").removeprefix("templates/").removesuffix(".j2"))
' "$SRC/component.yaml")

render_component() {  # renders templates/ into $WORK/rendered
  [ -d "$SRC/templates" ] || return 0
  [ -f "$INPUTS" ] || { echo "$COMP has templates/ but no $INPUTS" >&2; exit 2; }
  uv run --project "$ROOT" "$ROOT/tools/domosenso_render.py" "$SRC" --inputs "$INPUTS" --home-inputs "${HOME_INPUTS:-$ROOT/examples/demo-home/home.inputs.yaml}" --out "$WORK/rendered" > /dev/null \
    || { echo "render failed" >&2; exit 1; }
}

install_component() {  # $1 = config dir
  mkdir -p "$1/blueprints" "$1/packages" "$1/dashboards" "$1/www"
  [ -d "$SRC/ha/blueprints" ] && cp -R "$SRC/ha/blueprints/." "$1/blueprints/"
  uv run --project "$ROOT" "$ROOT/tools/domosenso_install.py" "$SRC" --config "$1" > /dev/null \
    || { echo "install failed" >&2; exit 1; }
  [ -n "$HA_INSTANCE" ] && cp "$ROOT/$HA_INSTANCE" "$1/packages/"
  [ -d "$WORK/rendered" ] || return 0
  local f name
  for f in "$WORK"/rendered/*.yaml; do
    [[ $'\n'"$ASSISTANT_BINDINGS"$'\n' == *$'\n'"${f#"$WORK/rendered/"}"$'\n'* ]] && continue
    name=$(basename "$f" .yaml)
    case "$name" in
      dashboard.*)
        cp "$f" "$1/dashboards/$COMP.${name#dashboard.}.yaml" ;;
      # Any other <name>.<lang>.yaml comes from a language template: a dashboard as well.
      *.*) cp "$f" "$1/dashboards/$name.yaml" ;;
      package) cp "$f" "$1/packages/${COMP//-/_}.yaml" ;;
      *) cp "$f" "$1/packages/${COMP//-/_}_$name.yaml" ;;
    esac
  done
  # A folder sensor's path must exist (cv.isdir), so make the ones under /config.
  uv run --project "$ROOT" python - "$1" <<'PY'
import sys, pathlib, yaml
config = pathlib.Path(sys.argv[1])
for package in (config / "packages").glob("*.yaml"):
    data = yaml.safe_load(package.read_text()) or {}
    for entry in data.get("sensor") or []:
        folder = entry.get("folder") if entry.get("platform") == "folder" else None
        if folder and folder.startswith("/config/"):
            (config / folder[len("/config/"):]).mkdir(parents=True, exist_ok=True)
PY
}

write_configuration() {  # $1 = config dir
  {
    printf 'homeassistant:\n  packages: !include_dir_named packages\n  allowlist_external_dirs: [/config/www]\n'
    [ -d "$1/themes" ] && printf 'frontend:\n  themes: !include_dir_merge_named themes\n'
    local d first=1
    for d in "$1"/dashboards/*.yaml; do
      [ -e "$d" ] || continue
      if [ $first = 1 ]; then printf 'lovelace:\n  dashboards:\n'; first=0; fi
      local slug; slug=$(basename "$d" .yaml | tr '._' '--')
      printf '    dashboard-%s:\n      mode: yaml\n      title: %s\n      filename: dashboards/%s\n' "$slug" "$slug" "$(basename "$d")"
    done
  } > "$1/configuration.yaml"
}

check() {  # $1 = label, $2 = config dir
  docker run --rm -v "$2:/config" --entrypoint python "homeassistant/home-assistant:$HA_VERSION" \
    -m homeassistant --script check_config -c /config --json > "$WORK/$1.json" 2> "$WORK/$1.err"
  uv run --project "$ROOT" "$ROOT/tools/check_config_parse.py" "$1" "$WORK/$1.json" "$WORK/$1.err"
}
count() { cat "$WORK/$1.json.count"; }

# fresh
render_component
F=$WORK/fresh; mkdir -p "$F"
install_component "$F"
write_configuration "$F"
check fresh "$F"

echo "work dir: $WORK"
[ "$(count fresh)" -eq 0 ]
