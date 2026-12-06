"""Writes an invisible Xcursor theme, so the kiosk never shows a mouse pointer.

cage draws a pointer as soon as any mouse-like device exists (the touch screen and the keyboard
both announce one); with XCURSOR_THEME=blank every cursor is one transparent pixel.
Run on the NUC by install.sh: python3 blank_cursor.py /usr/share/icons/blank
"""

import struct
import sys
from pathlib import Path

IMAGE = 0xFFFD0002
NOMINAL = 24

# The names X, Wayland and CSS cursors are looked up by.
CURSOR_NAMES = """default left_ptr arrow top_left_arrow pointer hand1 hand2 pointing_hand text xterm ibeam
vertical-text crosshair cross move fleur grab grabbing openhand closedhand all-scroll not-allowed
no-drop forbidden circle wait watch progress left_ptr_watch help question_arrow context-menu cell
copy alias dnd-move dnd-copy dnd-link dnd-none zoom-in zoom-out col-resize row-resize ew-resize
ns-resize nesw-resize nwse-resize e-resize w-resize n-resize s-resize ne-resize nw-resize
se-resize sw-resize sb_h_double_arrow sb_v_double_arrow size_hor size_ver size_bdiag size_fdiag
right_ptr pencil""".split()


def blank_cursor() -> bytes:
    header = struct.pack("<4sIII", b"Xcur", 16, 0x10000, 1)
    toc = struct.pack("<III", IMAGE, NOMINAL, 28)
    image = struct.pack("<IIIIIIIII", 36, IMAGE, NOMINAL, 1, 1, 1, 0, 0, 0)
    return header + toc + image + b"\x00\x00\x00\x00"


def write_theme(root: Path) -> None:
    cursors = root / "cursors"
    cursors.mkdir(parents=True, exist_ok=True)
    data = blank_cursor()
    for name in CURSOR_NAMES:
        (cursors / name).write_bytes(data)
    (root / "index.theme").write_text("[Icon Theme]\nName=blank\nComment=Invisible cursors for the screen host\n")


if __name__ == "__main__":
    write_theme(Path(sys.argv[1]))
