#!/usr/bin/env bash
# Installs the live-sound relay on the screen host; safe to run again.
# On the PC, in this folder: sudo ./install.sh   (components/live-sound/README.md)
# The port: the component's input relay_port, given as sudo RELAY_PORT=<port> ./install.sh (default 8124);
# written only into a new relay.env, an existing one is the home's.
# Then, once, by a human: systemctl start live-sound-relay   (a service next to Home Assistant).
# Run again after an upgrade: a running relay is restarted on the new code, a stopped one stays stopped.
# The analysis (SPEC-085, the input `analysis`): sudo ANALYSIS=1 ./install.sh, with ANALYSIS_PORT (8125)
# and RHYTHM_BOARD (a board's MAC, empty: the clearest) written into a new analysis.env; then, once,
# by a human: systemctl start live-sound-analysis. ROOM_CURVE_REFERENCE (SPEC-090, a board's MAC, empty:
# the board with the most bass) goes into a new analysis.env too; in an existing one, add the line by hand.
# So do ROOM_AVERAGE (SPEC-093, mean_db or power) and ROOM_WEIGHTS (mac=weight,...; empty: 1 each).
set -euo pipefail
cd "$(dirname "$0")"

apt-get install -y --no-install-recommends python3-websockets
if [ "${ANALYSIS:-0}" = 1 ]; then
  apt-get install -y --no-install-recommends python3-numpy
fi

install -m 644 systemd/live-sound-relay.service /etc/systemd/system/

# The relay and its web files (/client.js, /worker.js); the settings are kept when present (the home's own).
rm -rf /opt/live-sound && install -d /opt/live-sound
cp -r live_relay live_analysis /opt/live-sound/
find /opt/live-sound -name __pycache__ -prune -exec rm -rf {} +
install -d -m 755 /etc/live-sound
if [ ! -f /etc/live-sound/relay.env ]; then
  printf 'RELAY_DEVICE=/dev/ttyACM0\nRELAY_PORT=%s\n' "${RELAY_PORT:-8124}" > /etc/live-sound/relay.env
fi

if [ "${ANALYSIS:-0}" = 1 ]; then
  install -m 644 systemd/live-sound-analysis.service /etc/systemd/system/
  if [ ! -f /etc/live-sound/analysis.env ]; then
    printf 'RELAY_PORT=%s\nANALYSIS_PORT=%s\nRHYTHM_BOARD=%s\nROOM_CURVE_REFERENCE=%s\nROOM_AVERAGE=%s\nROOM_WEIGHTS=%s\nREFERENCE_DEVICE=%s\n' \
      "${RELAY_PORT:-8124}" "${ANALYSIS_PORT:-8125}" "${RHYTHM_BOARD:-}" "${ROOM_CURVE_REFERENCE:-}" \
      "${ROOM_AVERAGE:-mean_db}" "${ROOM_WEIGHTS:-}" "${REFERENCE_DEVICE:-}" > /etc/live-sound/analysis.env
  elif [ -n "${REFERENCE_DEVICE:-}" ] && ! grep -q '^REFERENCE_DEVICE=' /etc/live-sound/analysis.env; then
    # SPEC-095: an existing environment file gains the reference; the rest of it stays the home's
    printf 'REFERENCE_DEVICE=%s\n' "$REFERENCE_DEVICE" >> /etc/live-sound/analysis.env
  fi
  case "${REFERENCE_DEVICE:-}" in
    *Loopback*)
      # SPEC-095: the ALSA loopback a player zone plays into, loaded now and at every boot
      echo snd-aloop > /etc/modules-load.d/live-sound-loopback.conf
      modprobe snd-aloop
      ;;
  esac
fi

systemctl daemon-reload
systemctl enable live-sound-relay.service
systemctl try-restart live-sound-relay.service
if [ "${ANALYSIS:-0}" = 1 ]; then
  systemctl enable live-sound-analysis.service
  systemctl try-restart live-sound-analysis.service
fi
echo "installed"
