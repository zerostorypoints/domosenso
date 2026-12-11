"""Writes fixture-config.json: the `ramka-app` card config of the demo home's wall screen, as the
catalog renders it (examples/demo-home/inputs/ramka.yaml, language en); and fixture-notices.<lang>.json
(en, pl): the notices strings files a home gets, folded by the CLI's own index code from every catalog
component that declares notices.

    uv run python components/ramka/cards/ng/testing/make_fixture.py

Run from the repository root; commit the result when the dashboard template or a component's notices
or their texts change.
"""
import json
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / "tools"))
import domosenso_render as dr  # noqa: E402
from domosenso_cli import notices_index  # noqa: E402
from notices import home_file  # noqa: E402

COMP = ROOT / "components" / "ramka"
DEMO = ROOT / "examples" / "demo-home" / "inputs" / "ramka.yaml"
OUT = Path(__file__).with_name("fixture-config.json")
NOTICES_LANGS = ("en", "pl")


def build(tmp: Path) -> dict:
    inputs = yaml.safe_load(DEMO.read_text(encoding="utf-8"))
    dr.render_component(COMP, inputs, tmp)
    dash = yaml.safe_load((tmp / "ramka-ng.en.yaml").read_text(encoding="utf-8"))
    return dash["views"][0]["cards"][0]


def notices_strings() -> dict[str, str]:
    """lang -> the text of www/domosenso/notices/<lang>.json for a home with every catalog component
    that declares notices."""
    components = []
    for manifest_file in sorted((ROOT / "components").glob("*/component.yaml")):
        manifest = yaml.safe_load(manifest_file.read_text(encoding="utf-8")) or {}
        data = home_file(manifest_file.parent, manifest)
        if data is not None:
            components.append(data)
    files = notices_index.language_files(components)
    return {lang: notices_index._json(files[lang]) for lang in NOTICES_LANGS}


if __name__ == "__main__":
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        card = build(Path(d) / "out")
    OUT.write_text(json.dumps(card, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}")
    for lang, text in notices_strings().items():
        target = OUT.with_name(f"fixture-notices.{lang}.json")
        target.write_text(text, encoding="utf-8")
        print(f"wrote {target.relative_to(ROOT)}")
