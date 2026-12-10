"""SPEC-076: the quantities vocabulary (`quantities/<id>.yaml`)."""
from pathlib import Path

import yaml

import catalog_check as cc
from notices import quantity_ids

REPO = Path(__file__).resolve().parent.parent


def test_first_set_of_quantities():
    assert quantity_ids(REPO) == {"temperature", "humidity", "co2", "pm2_5", "voc", "nox", "noise",
                                  "illuminance", "power", "soil_moisture", "wind"}


def test_every_quantity_passes_and_names_three_languages():
    for path in sorted((REPO / "quantities").glob("*.yaml")):
        assert cc.check_quantity(path, REPO) == []


def test_indices_are_marked():
    data = {p.stem: yaml.safe_load(p.read_text()) for p in (REPO / "quantities").glob("*.yaml")}
    assert data["voc"]["index"] is True and data["nox"]["index"] is True and data["co2"]["index"] is False
    assert sorted(k for k, v in data.items() if v["index"]) == ["nox", "voc"]


def test_file_name_must_equal_id(tmp_path):
    (tmp_path / "quantities").mkdir()
    bad = tmp_path / "quantities" / "co2.yaml"
    bad.write_text("id: carbon\nunits: [ppm]\ndevice_class: carbon_dioxide\nindex: false\nnames: {en: CO2, de: CO2, pl: CO2}\n")
    assert any("id" in e for e in cc.check_quantity(bad, tmp_path))


def test_a_missing_language_is_an_error(tmp_path):
    (tmp_path / "quantities").mkdir()
    bad = tmp_path / "quantities" / "co2.yaml"
    bad.write_text("id: co2\nunits: [ppm]\ndevice_class: carbon_dioxide\nindex: false\nnames: {en: CO2, de: CO2}\n")
    assert cc.check_quantity(bad, tmp_path)


def test_units_agree_with_the_bridge_schema():
    data = yaml.safe_load((REPO / "quantities" / "pm2_5.yaml").read_text())
    assert "µg/m³" in data["units"]


def test_a_catalog_without_quantities_still_passes(tmp_path):
    assert quantity_ids(tmp_path) == set()
    errors, _ = cc.check_catalog(REPO / "tests" / "fixtures" / "catalog")
    assert errors == []
