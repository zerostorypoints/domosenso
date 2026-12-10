"""SPEC-074: the notices a component declares (`notices.yaml`)."""
import json
import re
import shutil
from pathlib import Path

import pytest
import yaml

import catalog_check as cc
from notices import ATTENTION, load_notices

REPO = Path(__file__).resolve().parent.parent
CAT = REPO / "tests/fixtures/catalog"
DEMO = CAT / "components/demo-sensor"


def demo():
    return load_notices(DEMO, yaml.safe_load((DEMO / "component.yaml").read_text()), CAT)


def copy_of_demo(tmp_path, catalog_kind_change=None):
    """A copy of the demo component in tmp_path; `catalog_kind_change` edits its notices.yaml data."""
    target = tmp_path / "demo-sensor"
    shutil.copytree(DEMO, target)
    if catalog_kind_change:
        data = yaml.safe_load((target / "notices.yaml").read_text())
        catalog_kind_change(data)
        (target / "notices.yaml").write_text(yaml.safe_dump(data, sort_keys=False))
    return target, yaml.safe_load((target / "component.yaml").read_text())


def kind_named(data, name):
    return next(k for k in data["kinds"] if k["id"] == f"demo-sensor.{name}")


def test_attention_is_ordered_from_quiet_to_loud():
    assert ATTENTION == ("silent", "glance", "interrupt", "alarm")


def test_demo_component_declares_one_kind_per_class():
    assert {k["class"] for k in demo().values()} == {"condition", "event", "reminder", "activity", "suggestion", "question"}


def test_kinds_are_keyed_by_id():
    assert set(demo()) == {f"demo-sensor.{n}" for n in
                           ("co2_high", "cycle_finished", "filter_due", "cycle_running", "air_now", "what_is_this")}


@pytest.mark.parametrize("catalog, change, message", [
    (CAT, lambda k: k.update(id="other.co2_high"), "must start with"),
    (CAT, lambda k: k.update(facts=[{"role": "co2", "quantity": "radon"}]), "unknown quantity"),
    (CAT, lambda k: k.update({"class": "event", "expires_after": None}), "expires_after"),
    (CAT, lambda k: k.update(attention="alarm", certainty=["hypothesis"]), "hypothesis"),
    (REPO, lambda k: k["actions"].append({"id": "x", "type": "act", "action": "awnings.retract", "run": "script.c"}), "exactly one of"),
    (REPO, lambda k: k["actions"].append({"id": "x", "type": "act"}), "exactly one of"),
    (REPO, lambda k: k["actions"].append({"id": "x", "type": "act", "action": "awnings.fly"}), "unknown action"),
    (CAT, lambda k: k["actions"].append({"id": "open", "type": "open", "page": "air"}), "duplicate action id"),
    (CAT, lambda k: k["actions"].append({"id": "x", "type": "answer", "options": [
        {"value": "a", "label_key": "notice.a"}, {"value": "b", "label_key": "notice.b"}]}), "only on a question"),
    (CAT, lambda k: k.update(severity=["fatal"]), "fatal"),
])
def test_a_wrong_kind_is_refused_with_its_reason(tmp_path, catalog, change, message):
    component, manifest = copy_of_demo(tmp_path, lambda data: change(kind_named(data, "co2_high")))
    with pytest.raises(ValueError, match=re.escape(message)) as raised:
        load_notices(component, manifest, catalog)
    assert "notices.yaml" in str(raised.value)


def test_a_known_action_of_another_component_is_accepted(tmp_path):
    component, manifest = copy_of_demo(tmp_path, lambda data: kind_named(data, "co2_high")["actions"].append(
        {"id": "retract", "type": "act", "action": "awnings.retract", "confirmation": "none", "style": "default"}))
    assert "retract" in [a["id"] for a in load_notices(component, manifest, REPO)["demo-sensor.co2_high"]["actions"]]


def with_legacy(value):
    def change(data):
        kind_named(data, "co2_high")["attention_legacy"] = value
    return change


def test_a_legacy_attention_mapping_may_use_placeholders_and_foreign_keys(tmp_path):
    legacy = {"key": "air_<room>", "label_key": "ng.attention.air", "icon": "mdi:molecule-co2"}
    component, manifest = copy_of_demo(tmp_path, with_legacy(legacy))
    assert load_notices(component, manifest, CAT)["demo-sensor.co2_high"]["attention_legacy"] == legacy
    legacy["key"] = "plant_<object id>"
    component, manifest = copy_of_demo(tmp_path / "again", with_legacy(legacy))
    load_notices(component, manifest, CAT)


@pytest.mark.parametrize("legacy", [
    {"key": "Air Room", "label_key": "ng.attention.air", "icon": "mdi:x"},
    {"key": "air_<room>", "label_key": "ng.attention.air"},
    {"key": "air_<room>", "label_key": "Not A Key", "icon": "mdi:x"},
])
def test_a_wrong_legacy_attention_mapping_is_refused(tmp_path, legacy):
    component, manifest = copy_of_demo(tmp_path, with_legacy(legacy))
    with pytest.raises(ValueError, match="attention_legacy"):
        load_notices(component, manifest, CAT)


def test_the_legacy_label_is_not_the_declaring_components_to_translate(tmp_path):
    legacy = {"key": "air_<room>", "label_key": "ng.attention.air", "icon": "mdi:x"}
    component, manifest = copy_of_demo(tmp_path, with_legacy(legacy))
    assert cc.check_translations(component) == ([], [])


def test_a_malformed_notices_file_is_reported_with_its_path(tmp_path):
    component, manifest = copy_of_demo(tmp_path)
    (component / "notices.yaml").write_text("kinds: [unclosed")
    with pytest.raises(ValueError, match="notices.yaml: cannot read"):
        load_notices(component, manifest, CAT)


def test_a_notices_file_without_kinds_is_refused(tmp_path):
    component, manifest = copy_of_demo(tmp_path, lambda data: data.update(kinds=[]))
    with pytest.raises(ValueError, match="kinds"):
        load_notices(component, manifest, CAT)


def test_reasons_need_a_translation_prefix(tmp_path):
    component, manifest = copy_of_demo(tmp_path, lambda data: kind_named(data, "co2_high")["text"].pop("reasons_prefix"))
    with pytest.raises(ValueError, match="reasons need text.reasons_prefix"):
        load_notices(component, manifest, CAT)


def test_an_unparsable_actions_file_of_another_component_is_named(tmp_path):
    shutil.copytree(CAT, tmp_path / "cat")
    other = tmp_path / "cat/components/other"
    other.mkdir()
    (other / "component.yaml").write_text("id: other\nassistant_actions: {version: 1, definition: actions.yaml, bindings: b}\n")
    (other / "actions.yaml").write_text("actions: [unclosed")
    component, manifest = copy_of_demo(tmp_path)
    with pytest.raises(ValueError, match="other/actions.yaml: cannot read") as raised:
        load_notices(component, manifest, tmp_path / "cat")
    assert "unknown action" not in str(raised.value)


def test_a_missing_key_in_another_language_is_reported_once(tmp_path):
    component, _ = copy_of_demo(tmp_path)
    edit_translation(component, "de", lambda n: n["co2_high"].pop("body"))
    errors, warnings = cc.check_translations(component)
    messages = [m for m in errors + warnings if "notice.co2_high.body" in m]
    assert len(messages) == 1


def test_a_kind_id_is_declared_once(tmp_path):
    def twice(data):
        data["kinds"].append(dict(kind_named(data, "co2_high")))
    component, manifest = copy_of_demo(tmp_path, twice)
    with pytest.raises(ValueError, match="duplicate kind id"):
        load_notices(component, manifest, CAT)


@pytest.mark.parametrize("name", ["air_now", "what_is_this"])
def test_a_suggestion_and_a_question_carry_facts(tmp_path, name):
    component, manifest = copy_of_demo(tmp_path, lambda data: kind_named(data, name).update(facts=[]))
    with pytest.raises(ValueError, match="facts"):
        load_notices(component, manifest, CAT)


@pytest.mark.parametrize("change, message", [
    (lambda k: k["actions"].clear(), "exactly one answer action"),
    (lambda k: k["actions"].append(dict(k["actions"][0], id="second")), "exactly one answer action"),
    (lambda k: k["actions"][0].update(options=k["actions"][0]["options"][:1]), "at least two options"),
])
def test_a_question_kind_needs_one_answer_action_with_two_options_or_more(tmp_path, change, message):
    component, manifest = copy_of_demo(tmp_path, lambda data: change(kind_named(data, "what_is_this")))
    with pytest.raises(ValueError, match=message):
        load_notices(component, manifest, CAT)


def test_a_missing_notices_file_is_reported_with_its_path(tmp_path):
    component, manifest = copy_of_demo(tmp_path)
    (component / "notices.yaml").unlink()
    with pytest.raises(ValueError, match="notices.yaml"):
        load_notices(component, manifest, CAT)


def edit_translation(component, lang, change):
    path = component / "translations" / f"{lang}.json"
    data = json.loads(path.read_text())
    change(data["notice"])
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2))
    return path


def test_the_demo_component_passes_the_catalog_check():
    assert cc.check_component(DEMO / "component.yaml") == []
    assert cc.check_translations(DEMO) == ([], [])


def test_manifest_without_notices_is_unchanged():
    assert cc.check_component(REPO / "components/awnings/component.yaml") == []


def test_check_component_reports_a_wrong_kind(tmp_path):
    shutil.copytree(CAT, tmp_path / "cat")
    notices = tmp_path / "cat/components/demo-sensor/notices.yaml"
    data = yaml.safe_load(notices.read_text())
    data["kinds"][0]["facts"] = [{"role": "co2", "quantity": "radon"}]
    notices.write_text(yaml.safe_dump(data, sort_keys=False))
    errors = cc.check_component(tmp_path / "cat/components/demo-sensor/component.yaml")
    assert any("unknown quantity" in e for e in errors)


def test_missing_english_notice_key_is_reported_with_file_and_key(tmp_path):
    component, _ = copy_of_demo(tmp_path)
    edit_translation(component, "en", lambda n: n["co2_high"].pop("title"))
    errors, _ = cc.check_translations(component)
    assert any("en.json" in e and "notice.co2_high.title" in e for e in errors)


@pytest.mark.parametrize("lang", ["de", "pl"])
def test_missing_notice_key_in_another_language_is_an_error(tmp_path, lang):
    component, _ = copy_of_demo(tmp_path)
    edit_translation(component, lang, lambda n: n["co2_high"].pop("body"))
    errors, _ = cc.check_translations(component)
    assert any(f"{lang}.json" in e and "notice.co2_high.body" in e for e in errors)


def test_reason_keys_exist_for_every_reason(tmp_path):
    component, _ = copy_of_demo(tmp_path)
    edit_translation(component, "en", lambda n: n["co2_high"]["reason"].pop("rising"))
    errors, _ = cc.check_translations(component)
    assert any("en.json" in e and "notice.co2_high.reason.rising" in e for e in errors)


def test_answer_option_labels_need_translations(tmp_path):
    component, _ = copy_of_demo(tmp_path)
    edit_translation(component, "pl", lambda n: n["what_is_this"]["option"].pop("printer"))
    errors, _ = cc.check_translations(component)
    assert any("pl.json" in e and "notice.what_is_this.option.printer" in e for e in errors)


def test_the_real_catalog_still_passes_strict_check():
    for manifest in sorted((REPO / "components").glob("*/component.yaml")):
        assert cc.check_component(manifest) == [], manifest
