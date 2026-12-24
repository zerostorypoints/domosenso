"""The live-sound gateway (SPEC-084 section 3): its USB record, built with the system C++ compiler,
and its ESPHome package through a real `esphome config`.

The record header (usb_record.h) has no ESPHome or IDF dependency. The host test also wraps one
shared frame vector of each type into records (tests/fixtures/live_gateway/records.json), the exact
bytes the relay's tests parse.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
PACKAGE = REPO / "components" / "live-sound" / "esphome"
COMPONENT = PACKAGE / "components" / "live_gateway"
FIXTURES = Path(__file__).resolve().parent / "fixtures"
RECORDS = FIXTURES / "live_gateway" / "records.json"

needs_cxx = pytest.mark.skipif(shutil.which("c++") is None, reason="needs a C++ compiler")
needs_uvx = pytest.mark.skipif(shutil.which("uvx") is None, reason="needs uv (uvx esphome)")


def crc16_ccitt_false(data: bytes) -> int:
    crc = 0xFFFF
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def test_python_crc_reference():
    assert crc16_ccitt_false(b"123456789") == 0x29B1


# One record per frame type, from the frame vectors the firmware's host tests write; fictional MACs.
SOURCES = [
    ("vectors.json", 0, 1_000_000_123, "aa:bb:cc:dd:ee:10", -54),
    ("vectors.json", 2, 2_000_000_000_000, "aa:bb:cc:dd:ee:11", -71),
    ("vectors_type2.json", 0, 4_000_000_000_001, "aa:bb:cc:dd:ee:10", -55),
    ("vectors_type3.json", 0, 4_000_000_500_000, "aa:bb:cc:dd:ee:11", -60),
    ("vectors_type4.json", 0, 0xFFFF_FFFF_FFFF, "aa:bb:cc:dd:ee:10", -1),
]


@needs_cxx
def test_usb_record(tmp_path):
    exe = tmp_path / "test_usb_record"
    build = subprocess.run(["c++", "-std=c++17", "-O2", "-Wall", "-I", str(COMPONENT),
                            str(FIXTURES / "live_gateway" / "test_usb_record.cpp"), "-o", str(exe)],
                           capture_output=True, text=True)
    assert build.returncode == 0, build.stderr
    lines = []
    for name, index, rx_tsf, mac, rssi in SOURCES:
        frame = json.loads((FIXTURES / "live_frame" / name).read_text())[index]["hex"]
        lines.append(f"{rx_tsf} {mac} {rssi} {frame}\n")
    inputs = tmp_path / "payloads.txt"
    inputs.write_text("".join(lines))
    run = subprocess.run([str(exe), str(inputs), str(RECORDS)], capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr
    assert "FAIL" not in run.stdout and "ok usb_record" in run.stdout

    # The fixture, read back with an independent parser.
    records = json.loads(RECORDS.read_text())
    assert len(records) == len(SOURCES)
    for record, (_, _, rx_tsf, mac, rssi) in zip(records, SOURCES):
        raw = bytes.fromhex(record["hex"])
        payload = bytes.fromhex(record["payload"])
        assert raw[:2] == b"\xa5\x5a"
        assert int.from_bytes(raw[2:4], "little") == 8 + 6 + 1 + len(payload) == len(raw) - 6
        assert int.from_bytes(raw[4:12], "little") == rx_tsf == record["rx_tsf"]
        assert raw[12:18] == bytes.fromhex(mac.replace(":", "")) and record["mac"] == mac
        assert int.from_bytes(raw[18:19], "little", signed=True) == rssi == record["rssi"]
        assert raw[19:-2] == payload and payload[:2] == b"DS"
        assert int.from_bytes(raw[-2:], "little") == crc16_ccitt_false(raw[2:-2])
    assert [len(bytes.fromhex(r["hex"])) for r in records] == [87, 87, 460, 56, 62]


def _gateway_config(tmp_path, boards, bssid="aa:bb:cc:dd:ee:01"):
    """The package from the working tree, its external component loaded locally (not from the tag)."""
    pkg = tmp_path / "pkg"
    shutil.copytree(PACKAGE, pkg, ignore=shutil.ignore_patterns(".esphome", "__pycache__"))
    gateway = pkg / "live-sound-gateway.yaml"
    text = gateway.read_text()
    source = ("  - source:\n      type: git\n      url: https://github.com/zerostorypoints/domosenso\n"
              "      ref: live-sound/0.2.0\n      path: components/live-sound/esphome/components\n")
    assert source in text
    gateway.write_text(text.replace(source, f"  - source:\n      type: local\n      path: {pkg / 'components'}\n"))
    board_lines = "".join(f'    - {{name: {name}, mac: "{mac}"}}\n' for name, mac in boards)
    device = tmp_path / "live-sound-gateway.yaml"
    device.write_text(
        "substitutions:\n"
        f'  bssid: "{bssid}"\n'
        + ("  boards:\n" + board_lines if boards else "  boards: []\n") +
        f"packages:\n  gateway: !include {gateway}\n"
        "api:\n  encryption:\n    key: !secret api_encryption_key\n")
    (tmp_path / "secrets.yaml").write_text(
        'wifi_ssid: "check"\nwifi_password: "check-password"\n'
        'api_encryption_key: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="\n')
    return subprocess.run(["uvx", "--from", "esphome==2026.9.1", "esphome", "config", str(device)],
                          capture_output=True, text=True, timeout=600)


@needs_uvx
def test_gateway_package_with_two_boards(tmp_path):
    result = _gateway_config(tmp_path, [("Sofa", "aa:bb:cc:dd:ee:10"), ("Desk", "aa:bb:cc:dd:ee:11")])
    assert result.returncode == 0, result.stdout + result.stderr
    out = result.stdout
    for name in ("Sofa live frames", "Sofa live RSSI", "Desk live frames", "Desk live RSSI",
                 "Live channel", "Live BSSID", "Live drops"):
        assert f"name: {name}" in out, name
    assert "AA:BB:CC:DD:EE:10" in out and "AA:BB:CC:DD:EE:11" in out
    # Pinned to the boards' access point; a sleeping radio would miss frames.
    assert "bssid: AA:BB:CC:DD:EE:01" in out
    assert "power_save_mode: NONE" in out
    # The binary records own USB-Serial-JTAG: the log goes to UART0.
    assert "hardware_uart: UART0" in out
    assert "CONFIG_ESP_CONSOLE_SECONDARY_NONE: y" in out
    assert "name: live-sound-gateway" in out


@needs_uvx
def test_gateway_package_without_boards(tmp_path):
    result = _gateway_config(tmp_path, [])
    assert result.returncode == 0, result.stdout + result.stderr
    assert "live frames" not in result.stdout
    assert "name: Live drops" in result.stdout


@needs_uvx
def test_gateway_refuses_an_invalid_board_mac(tmp_path):
    result = _gateway_config(tmp_path, [("Sofa", "aa:bb:cc:dd:ee")])
    assert result.returncode != 0
    assert "mac" in (result.stdout + result.stderr).lower()


@needs_uvx
def test_gateway_refuses_two_boards_with_one_mac(tmp_path):
    result = _gateway_config(tmp_path, [("Sofa", "aa:bb:cc:dd:ee:10"), ("Desk", "aa:bb:cc:dd:ee:10")])
    assert result.returncode != 0
    assert "twice" in result.stdout + result.stderr
