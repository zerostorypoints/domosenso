"""Writes fixture-config.json: the `ramka-app` card config of the demo home's wall screen, as the
catalog renders it (examples/demo-home/inputs/ramka.yaml, language en).

    uv run python components/ramka/cards/ng/testing/make_fixture.py

Run from the repository root; commit the result when the dashboard template changes.
"""
import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / "tools"))
import domosenso_render as dr  # noqa: E402

COMP = ROOT / "components" / "ramka"
DEMO = ROOT / "examples" / "demo-home" / "inputs" / "ramka.yaml"
OUT = Path(__file__).with_name("fixture-config.json")


def build(tmp: Path) -> dict:
    inputs = yaml.safe_load(DEMO.read_text(encoding="utf-8"))
    dr.render_component(COMP, inputs, tmp)
    dash = yaml.safe_load((tmp / "ramka-ng.en.yaml").read_text(encoding="utf-8"))
    return dash["views"][0]["cards"][0]


if __name__ == "__main__":
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        card = build(Path(d) / "out")
    OUT.write_text(json.dumps(card, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")
