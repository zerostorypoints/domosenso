#!/usr/bin/env bash
# Installs the live-sound relay on the screen host; safe to run again.
# On the PC, in this folder: sudo ./install.sh   (components/live-sound/README.md)
# Then, once, by a human: systemctl start live-sound-relay   (a service next to Home Assistant).
set -euo pipefail
cd "$(dirname "$0")"

apt-get install -y --no-install-recommends python3-websockets

install -m 644 systemd/live-sound-relay.service /etc/systemd/system/

# The relay and its web files (/client.js, /worker.js); the settings are kept when present (the home's own).
rm -rf /opt/live-sound && install -d /opt/live-sound
cp -r live_relay /opt/live-sound/
find /opt/live-sound -name __pycache__ -prune -exec rm -rf {} +
install -d -m 755 /etc/live-sound
if [ ! -f /etc/live-sound/relay.env ]; then
  printf 'RELAY_DEVICE=/dev/ttyACM0\nRELAY_PORT=8124\n' > /etc/live-sound/relay.env
fi

systemctl daemon-reload
systemctl enable live-sound-relay.service
echo "installed"
