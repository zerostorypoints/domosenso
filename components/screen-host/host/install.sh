#!/usr/bin/env bash
# Installs the screen host (kiosk + screen agent) on this PC; safe to run again.
# On the PC, in this folder: sudo ./install.sh   (components/screen-host/README.md)
# The HA token is not installed here: a human writes /etc/screen-host/token (README, step 6).
set -euo pipefail
cd "$(dirname "$0")"

apt-get install -y --no-install-recommends cage chromium wlr-randr \
  python3-websockets python3-evdev fonts-noto-core ddcutil

if ! id kiosk >/dev/null 2>&1; then
  useradd --create-home --shell /usr/sbin/nologin --groups video,render,input kiosk
fi
# The backlight over DDC/CI (ddcutil): Debian's package loads i2c-dev and gives the group i2c the bus.
usermod -aG i2c kiosk

# No pointer: an invisible cursor theme, and libinput ignores every non-touch mouse.
python3 blank_cursor.py /usr/share/icons/blank
install -m 644 udev/90-screen-host-no-pointer.rules /etc/udev/rules.d/
udevadm control --reload
udevadm trigger --subsystem-match=input --action=change

install -m 644 systemd/screen-host-kiosk.service systemd/screen-host-restart.service \
  systemd/screen-host-restart.timer /etc/systemd/system/
sed "s/KIOSK_UID/$(id -u kiosk)/g" systemd/screen-host-agent.service \
  > /etc/systemd/system/screen-host-agent.service

# The agent and the kiosk's launcher; the settings are kept when present (the home's own).
rm -rf /opt/screen-host && install -d /opt/screen-host
cp -r screen_agent /opt/screen-host/
install -m 755 kiosk-app /opt/screen-host/kiosk-app
find /opt/screen-host -name __pycache__ -prune -exec rm -rf {} +
install -d -o kiosk -m 700 /etc/screen-host
[ -f /etc/screen-host/agent.conf ] || install -o kiosk -m 600 agent.conf.example /etc/screen-host/agent.conf
[ -f /etc/screen-host/kiosk.env ] || install -m 644 kiosk.env.example /etc/screen-host/kiosk.env

systemctl daemon-reload
systemctl disable --now getty@tty1.service || true
systemctl set-default graphical.target
systemctl enable screen-host-kiosk.service screen-host-restart.timer screen-host-agent.service
systemctl restart screen-host-kiosk.service
systemctl start screen-host-restart.timer
echo "installed"
