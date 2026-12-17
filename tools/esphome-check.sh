#!/usr/bin/env bash
# Validate (and optionally compile) a component's ESPHome files the way a home would use them:
# the thin device files pull the package from a git remote at a tag. The remote here is a
# throwaway local repo built from the working tree (file:// URL), so nothing has to be published;
# github:// is the same code path with another URL. Secrets are fake.
#
#   tools/esphome-check.sh <component> [compile <device-file>...]
#
# Run from the repository root. Reads the instance from examples/demo-home/esphome/ and checks
# only the device files that pull a package of <component>. A component without esphome/ has
# nothing to check (exit 0). Needs uv (uvx esphome). Flashes nothing.
set -euo pipefail
shopt -s nullglob
COMP=${1:?component id}; shift
MODE=${1:-config}; [ $# -gt 0 ] && shift
SRC=$(pwd)
CDIR=$SRC/components/$COMP
INSTANCE=$SRC/examples/demo-home/esphome
[ -f "$CDIR/component.yaml" ] || { echo "no component $COMP" >&2; exit 2; }
# The ESPHome the component is tested with: the first of its manifest's `tested.esphome`, else the
# catalog's pin (awnings needs 2026.11.0, SPEC-058).
COMP_ESPHOME=$(python3 -c 'import re,sys
m=re.search(r"^  esphome: *\[\"?([0-9.]+)", open(sys.argv[1]).read(), re.M)
print(m.group(1) if m else "")' "$CDIR/component.yaml")
ESPHOME_VERSION=${ESPHOME_VERSION:-${COMP_ESPHOME:-2026.9.1}}
if [ ! -d "$CDIR/esphome" ]; then echo "$COMP has no esphome/: nothing to check"; exit 0; fi
VERSION=$(sed -n 's/^version: *//p' "$CDIR/component.yaml")
TAG="$COMP/$VERSION"
# One work dir per checkout: git worktrees run checks side by side and must not share it.
ROOT_ID=$(printf %s "$SRC" | { shasum -a 256 2>/dev/null || sha256sum; } | cut -c1-8)
WORK=${TMPDIR:-/tmp}/domosenso-esphome-check/$ROOT_ID/$COMP
rm -rf "$WORK"; mkdir -p "$WORK/remote" "$WORK/home"

# 1. A git "catalog" with the component at its tag. A device file that also loads another
# component's package (media-knob's beside bermuda-presence's proxy) gets that component from the
# working tree too, and each of its tags points at the same commit. The checked component gets only
# its manifest's tag: a demo file pinned to an older one still fails.
mkdir -p "$WORK/remote/components"
OTHERS=()
USERS=()
while read -r f; do
  [ -n "$f" ] && USERS+=("$f")
done < <(grep -l "github://zerostorypoints/domosenso/components/$COMP/" "$INSTANCE"/*.yaml /dev/null || true)
# No device file uses the component: no other packages (a grep with no file would read stdin).
if [ ${#USERS[@]} -gt 0 ]; then
  while read -r spec; do
    [ -n "$spec" ] && OTHERS+=("$spec")
  done < <(grep -ho "github://zerostorypoints/domosenso/components/[^/]*/[^@ ]*@[^ ]*" "${USERS[@]}" |
           sed -E 's#^github://zerostorypoints/domosenso/components/([^/]+)/[^@]*@(.*)$#\1 \2#' | sort -u)
fi
COMPS=("$COMP"); TAGS=("$TAG")
for spec in ${OTHERS[@]+"${OTHERS[@]}"}; do
  c=${spec%% *}; t=${spec#* }
  [ "$c" = "$COMP" ] && continue
  COMPS+=("$c"); TAGS+=("$t")
done
for c in $(printf '%s\n' "${COMPS[@]}" | sort -u); do
  cp -R "$SRC/components/$c" "$WORK/remote/components/"
  # A package that loads its own external_components from github (audio-sensor) points at this local
  # repo too, so the tag need not be published yet. The rewrite is of the checked copy only.
  for y in "$WORK"/remote/components/"$c"/esphome/*.yaml; do
    sed -i.bak "s#url: https://github.com/zerostorypoints/domosenso\$#url: file://$WORK/remote#" "$y" && rm -f "$y.bak"
  done
done
git -C "$WORK/remote" init -q
git -C "$WORK/remote" add -A
git -C "$WORK/remote" -c user.name=check -c user.email=check@localhost commit -qm "$TAG"
for t in $(printf '%s\n' "${TAGS[@]}" | sort -u); do git -C "$WORK/remote" tag "$t"; done

# 2. The home: device files with the github:// shorthand rewritten to the long form on file://.
# Only the device files that use one of this component's packages.
python3 - "$INSTANCE" "$WORK/home" "$WORK/remote" "$COMP" <<'PY'
import pathlib, re, sys
src, dst, remote = map(pathlib.Path, sys.argv[1:4])
comp = sys.argv[4]
pat = re.compile(r"^(\s+)(\w+): github://zerostorypoints/domosenso/(\S+)@(\S+)$", re.M)
for f in sorted(src.glob("*.yaml")):
    if f.name.endswith(".code.yaml"):
        # A device file's !include (gate-remote's captured code): copied beside it, never checked alone.
        (dst / f.name).write_text(f.read_text())
        continue
    if f"github://zerostorypoints/domosenso/components/{comp}/" not in f.read_text():
        print(f"skipped      {f.name} (no package of {comp})")
        continue
    text = pat.sub(lambda m: f"{m[1]}{m[2]}:\n{m[1]}  url: file://{remote}\n{m[1]}  ref: {m[4]}\n"
                             f"{m[1]}  files: [{m[3]}]\n{m[1]}  refresh: 0s", f.read_text())
    # A package in the long form (awnings' shade.yaml, with vars) names the repository itself.
    text = re.sub(r"^(\s+url: )https://github\.com/zerostorypoints/domosenso$", rf"\g<1>file://{remote}", text, flags=re.M)
    (dst / f.name).write_text(text)
PY
KEY=$(python3 -c 'import base64,os;print(base64.b64encode(os.urandom(32)).decode())')
printf 'wifi_ssid: "check"\nwifi_password: "check-password"\napi_encryption_key: "%s"\n' "$KEY" > "$WORK/home/secrets.yaml"
# Any other secret a device file reads (awnings_mqtt_password) gets a fake value too.
python3 - "$WORK/home" <<'PY'
import pathlib, re, sys
home = pathlib.Path(sys.argv[1])
secrets = home / "secrets.yaml"
have = set(re.findall(r"^(\w+):", secrets.read_text(), re.M))
keys = {k for f in home.glob("*.yaml") for k in re.findall(r"!secret (\w+)", f.read_text())}
with secrets.open("a") as out:
    for key in sorted(keys - have):
        out.write(f'{key}: "check-{key}"\n')
PY
# The factory image includes the package locally; build it from a copy so .esphome/ stays out of
# the catalog.
cp -R "$WORK/remote/components/$COMP/esphome" "$WORK/factory"

ESPHOME=(uvx --from "esphome==$ESPHOME_VERSION" esphome)
fail=0
# 3. The factory image and every device file. A package alone is not checked: without a device
# file it may lack required blocks (ble-proxy.yaml has no Wi-Fi network on purpose).
for f in "$WORK"/factory/*.factory.yaml "$WORK"/home/*.yaml; do
  [ "$(basename "$f")" = secrets.yaml ] && continue
  case "$f" in *.code.yaml) continue ;; esac
  if "${ESPHOME[@]}" config "$f" > "$WORK/$(basename "$f").out" 2>&1; then echo "config ok    $f"
  else echo "config FAIL  $f (see $WORK/$(basename "$f").out)"; fail=1; fi
done
if [ "$MODE" = compile ]; then
  for name in "$@"; do
    f=$WORK/home/$name; [ -f "$f" ] || f=$WORK/factory/$name
    if "${ESPHOME[@]}" compile "$f" > "$WORK/$name.compile.out" 2>&1; then
      echo "compile ok   $f: $(grep -E '^(RAM|Flash):' "$WORK/$name.compile.out" | tr -s ' ' | tr '\n' ' ')"
    else echo "compile FAIL $f (see $WORK/$name.compile.out)"; fail=1; fi
  done
fi
echo "work dir: $WORK"
exit $fail
