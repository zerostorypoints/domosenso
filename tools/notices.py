"""Home notices contract (SPEC-074): the catalog's vocabularies, read for checks and renderers."""
from __future__ import annotations

from pathlib import Path


def quantity_ids(catalog: Path) -> set[str]:
    """Ids of `quantities/*.yaml` under a catalog root; empty when it has no `quantities/`."""
    return {p.stem for p in (Path(catalog) / "quantities").glob("*.yaml")}
