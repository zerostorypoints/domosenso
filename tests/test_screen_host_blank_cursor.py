"""SPEC-064: screen-host's agent (components/screen-host/host/screen_agent), the invisible cursor theme."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
import struct

from blank_cursor import CURSOR_NAMES, blank_cursor, write_theme


def test_blank_cursor_is_one_transparent_pixel():
    data = blank_cursor()
    magic, header, version, ntoc = struct.unpack("<4sIII", data[:16])
    assert (magic, header, ntoc) == (b"Xcur", 16, 1)
    chunk_type, size, pos = struct.unpack("<III", data[16:28])
    assert chunk_type == 0xFFFD0002 and pos == 28
    width, height = struct.unpack("<II", data[28 + 16:28 + 24])
    assert (width, height) == (1, 1)
    assert data[-4:] == b"\x00\x00\x00\x00"


def test_theme_has_every_name(tmp_path):
    write_theme(tmp_path / "blank")
    for name in ("default", "left_ptr", "pointer", "text", "grab"):
        assert name in CURSOR_NAMES
        assert (tmp_path / "blank" / "cursors" / name).read_bytes() == blank_cursor()
    assert "Name=blank" in (tmp_path / "blank" / "index.theme").read_text()
