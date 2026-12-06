"""The knob's launcher ring (components/knob/esphome/knob_components/knob_ui/ring_layout.h): every
ring the knob can show, up to 8 entries (five apps and three Screen apps, SPEC-059 amendment 26),
in every language, keeps its boxes apart, inside the round screen and clear of the battery mark.

The header is compiled for the host with a small driver; the names' widths are those of the
knob's small font (Inter 400 at 20 px), measured once with Pillow from the font ESPHome downloads
(`.esphome/font/Inter@400@False@v1.ttf` of an esphome-check run) and rounded up. A new or longer
app name in the integration's strings (custom_components/domosenso_knob/const.py STRINGS) belongs
in APP_NAMES with its width."""
from __future__ import annotations

import itertools
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
HEADER_DIR = ROOT / "components" / "knob" / "esphome" / "knob_components" / "knob_ui"

# The launcher's app names (app_shortcuts, app_media, app_light, app_room, app_home) and their
# widths in px; Screen's fallback name is there too, though a Screen app shows its screen's label.
APP_NAMES = {
    "en": {"Shortcuts": 92, "Media": 58, "Light": 46, "Room": 55, "Home": 57},
    "de": {"Kurzbefehle": 117, "Medien": 71, "Licht": 45, "Raum": 54, "Wohnung": 92},
    "pl": {"Skróty": 62, "Multimedia": 104, "Światło": 68, "Pokój": 52, "Mieszkanie": 105},
}
SCREEN_FALLBACK = {"en": 68, "de": 97, "pl": 54}  # Screen, Bildschirm, Ekran
# Screen labels: a short one ("Ramka"), a long one ("Media screen") and the longest a label can be
# (48 characters of W).
SCREEN_LABELS = {"short": 64, "long": 129, "longest": 960}

DRIVER = r"""
#include <cstdio>
#include <vector>
#include "ring_layout.h"
using namespace esphome::knob_ui::ring;
int main() {
  int n;
  while (std::scanf("%d", &n) == 1) {
    std::vector<int> w(n);
    std::vector<bool> cut(n);
    for (int i = 0; i < n; i++) {
      int c;
      std::scanf("%d %d", &w[i], &c);
      cut[i] = c != 0;
    }
    const Layout l = layout(w, cut);
    for (int i = 0; i < n; i++) {
      const Box b = box_at(l.angles[i], l.widths[i]);
      const float *a = l.angles.data();
      std::printf("%d %d %d %d %.4f\n", b.x1, b.y1, b.x2, b.y2, a[i]);
    }
    std::printf("end\n");
  }
}
"""


@pytest.fixture(scope="module")
def layout(tmp_path_factory):
    compiler = shutil.which("c++") or shutil.which("g++") or shutil.which("clang++")
    if compiler is None:
        pytest.skip("no C++ compiler on this host")
    work = tmp_path_factory.mktemp("ring")
    (work / "driver.cpp").write_text(DRIVER)
    binary = work / "driver"
    subprocess.run([compiler, "-std=c++17", "-O1", f"-I{HEADER_DIR}", str(work / "driver.cpp"), "-o", str(binary)],
                   check=True)

    def run(rings: list[list[tuple[int, bool]]]) -> list[list[tuple]]:
        text = "".join(f"{len(r)} " + " ".join(f"{w} {int(c)}" for w, c in r) + "\n" for r in rings)
        out = subprocess.run([str(binary)], input=text, capture_output=True, text=True, check=True).stdout
        result, current = [], []
        for line in out.splitlines():
            if line == "end":
                result.append(current)
                current = []
            else:
                x1, y1, x2, y2, a = line.split()
                current.append((int(x1), int(y1), int(x2), int(y2), float(a)))
        return result

    return run


def constants() -> dict[str, int]:
    import re

    text = (HEADER_DIR / "ring_layout.h").read_text()
    return {k: int(v) for k, v in re.findall(r"\b([A-Z_0-9]+) = (-?\d+)[;,]", text)}


def rings():
    """Every ring: the apps a room can have (Home always), 0 to 3 Screen apps with each label length."""
    for lang, names in APP_NAMES.items():
        shortcuts, media, light, room, home = names.items()
        for present in itertools.product([False, True], repeat=4):
            apps = [a for a, on in zip((shortcuts, media, light, room), present, strict=True) if on]
            for screens in range(4):
                for label in SCREEN_LABELS:
                    entries = [(w, False) for _, w in apps]
                    entries += [(SCREEN_LABELS[label], True)] * screens
                    entries.append((home[1], False))
                    yield f"{lang}-{'/'.join(n for n, _ in apps)}-{screens}x{label}", entries
            # Amendment 24's Screen app (an older integration): named Screen.
            yield f"{lang}-fallback", [(w, False) for _, w in apps] + [(SCREEN_FALLBACK[lang], False), (home[1], False)]


def test_every_ring_fits(layout):
    c = constants()
    cases = list(rings())
    results = layout([entries for _, entries in cases])
    problems = []
    for (name, entries), boxes in zip(cases, results, strict=True):
        n = len(boxes)
        for i, j in itertools.combinations(range(n), 2):
            a, b = boxes[i], boxes[j]
            dx = min(a[2], b[2]) - max(a[0], b[0])
            dy = min(a[3], b[3]) - max(a[1], b[1])
            if dx > -c["GAP"] and dy > -c["GAP"]:
                problems.append(f"{name}: entries {i} and {j} touch ({dx} x {dy} px)")
        for i, (x1, y1, x2, y2, _) in enumerate(boxes):
            far = max(abs(x1), abs(x2)) ** 2 + max(abs(y1), abs(y2)) ** 2
            if far > (c["RIM_R"] + 1) ** 2:  # the box is placed on whole pixels
                problems.append(f"{name}: entry {i} crosses the rim ({far ** 0.5:.1f})")
            if (x1 < c["TOP_RESERVE_W"] // 2 + c["MARGIN"] and x2 > -c["TOP_RESERVE_W"] // 2 - c["MARGIN"]
                    and y1 < c["TOP_RESERVE_Y2"] + c["MARGIN"]):
                problems.append(f"{name}: entry {i} covers the battery mark")
        # Clockwise from 12 o'clock, in order.
        angles = [b[4] for b in boxes]
        if abs(angles[0] + 1.5708) > 1e-3 or angles != sorted(angles):
            problems.append(f"{name}: the order changed: {angles}")
    assert not problems, "\n".join(problems[:80])


def test_only_screen_labels_are_cut_and_only_when_needed(layout):
    c = constants()
    longest = APP_NAMES["pl"]["Mieszkanie"]
    long_label = SCREEN_LABELS["long"]
    # The densest ring: app names keep their full width; the screens' labels narrow.
    dense = [(longest, False)] * 5 + [(long_label, True)] * 3
    # Two screens with the owner's kind of labels: nothing is cut.
    two = [(w, False) for w in APP_NAMES["en"].values()][:4] + [(SCREEN_LABELS["short"], True), (long_label, True),
                                                                (APP_NAMES["en"]["Home"], False)]
    boxes_dense, boxes_two = layout([dense, two])
    assert all(b[2] - b[0] == longest + c["BOX_PAD"] for b in boxes_dense[:5])
    assert all(b[2] - b[0] < long_label + c["BOX_PAD"] for b in boxes_dense[5:])
    assert [b[2] - b[0] for b in boxes_two[4:6]] == [max(c["BOX_MIN_W"], SCREEN_LABELS["short"] + c["BOX_PAD"]),
                                                    long_label + c["BOX_PAD"]]


def test_a_ring_that_fits_keeps_its_even_spread(layout):
    import math

    six = [(w, False) for w in APP_NAMES["en"].values()] + [(SCREEN_LABELS["short"], True)]
    (boxes,) = layout([six])
    n = len(six)
    assert [round(b[4], 3) for b in boxes] == [round(-math.pi / 2 + 2 * math.pi * i / n, 3) for i in range(n)]
