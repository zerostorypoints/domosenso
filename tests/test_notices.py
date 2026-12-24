"""SPEC-076: the notices a component declares (`notices.yaml`)."""
import copy
import json
import re
import shutil
from pathlib import Path

import pytest
import yaml

import catalog_check as cc
import catalog_index
from notices import (ATTENTION, RESPONSE_CLASSES, breaking_changes, check_references, load_notices, newer, notice_id,
                     validate_notice, validate_receipt)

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
                           ("co2_high", "cycle_finished", "filter_due", "cycle_running", "air_now", "what_is_this", "sensor_stale")}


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


@pytest.mark.parametrize("manifest_text, message", [
    ("- just\n- a list\n", "expected a mapping"),
    ("id: other\nassistant_actions: actions.yaml\n", "assistant_actions: expected a mapping"),
])
def test_a_malformed_manifest_of_another_component_is_named_not_a_crash(tmp_path, manifest_text, message):
    shutil.copytree(CAT, tmp_path / "cat")
    other = tmp_path / "cat/components/other"
    other.mkdir()
    (other / "component.yaml").write_text(manifest_text)
    component, manifest = copy_of_demo(tmp_path)
    with pytest.raises(ValueError, match=re.escape(message)) as raised:
        load_notices(component, manifest, tmp_path / "cat")
    assert "other/component.yaml" in str(raised.value)


def test_a_notices_entry_that_is_a_string_is_reported_not_a_crash(tmp_path):
    path = _demo_manifest_in(tmp_path, notices="notices.yaml")
    errors = cc.check_component(path)
    assert any("notices" in e for e in errors)
    errors, _ = cc.check_translations(path.parent)
    assert not any("notice.co2_high" in e for e in errors)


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
    assert cc.check_component(REPO / "components/lights/component.yaml") == []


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


FIX = REPO / "tests/fixtures/notices"


def good(name):
    return json.loads((FIX / f"{name}.json").read_text())


def receipt_for(response, notice, **change):
    """The fixture receipt of a response, pointed at `notice`."""
    base = json.loads((FIX / "receipts.json").read_text())[response]
    base.update(id=notice["id"], occurrence=notice.get("occurrence"), revision=notice["revision"])
    base.update(change)
    return base


@pytest.mark.parametrize("name", ["condition", "event", "reminder", "activity", "suggestion", "question"])
def test_one_valid_notice_per_class(name):
    assert validate_notice(good(name), demo()) == []


@pytest.mark.parametrize("name, change, message", [
    ("condition", lambda n: n.update(updated="2026-12-10T19:05:00"), "time zone"),
    ("condition", lambda n: n.update(kind="nobody.knows", id="nobody.knows/room:living_room"), "unknown kind"),
    ("condition", lambda n: n["text"]["vars"].update(value=[1420]), "vars"),
    ("condition", lambda n: n.update(id="demo-sensor.co2_high/room:kitchen"), "id does not match"),
    ("condition", lambda n: n.update(attention="interrupt"), "above the kind's ceiling"),
    ("condition", lambda n: n.update(severity="info"), "severity"),
    ("condition", lambda n: n.update(because=["sunny"]), "unknown reason"),
    ("condition", lambda n: n.update(certainty="hypothesis", attention="interrupt"), "hypothesis"),
    ("event", lambda n: n["time"].update(expires=None), "expires"),
    ("event", lambda n: n.update(occurrence=None), "occurrence"),
    ("reminder", lambda n: n["time"].update(due=None), "due"),
    ("activity", lambda n: n.update(progress={"value": 140, "max": 100, "unit": "%"}), "progress"),
    ("suggestion", lambda n: n.update(facts=[]), "facts"),
    ("suggestion", lambda n: n.update(text={"title": "Air the room", "body": "x", "lang": "en"}, facts=[]), "facts"),
    ("question", lambda n: n.update(actions=[]), "answer"),
    ("condition", lambda n: n["time"].update(expires="2026-12-10T18:00:00+01:00"), "before"),
    ("condition", lambda n: n.update(realert=True, revision=1), "realert"),
    ("condition", lambda n: n.update(subject={"type": "home", "key": "living_room"}), "home"),
    ("condition", lambda n: n.update(notice=2), "notice"),
])
def test_a_wrong_notice_is_refused_with_its_reason(name, change, message):
    notice = good(name)
    change(notice)
    assert any(message in e for e in validate_notice(notice, demo()))


def test_rendered_text_is_allowed_on_a_notice_with_facts():
    notice = good("suggestion")
    notice["text"] = {"title": "Air the room", "body": "CO2 is high.", "lang": "en"}
    assert validate_notice(notice, demo()) == []


def test_rendered_text_without_facts_is_refused_even_when_the_class_needs_none():
    notice = good("condition")
    notice["text"] = {"title": "CO2 is high", "body": "x", "lang": "en"}
    del notice["facts"]
    assert any("facts" in e for e in validate_notice(notice, demo()))


def test_a_consumer_ignores_fields_it_does_not_know():
    notice = good("condition")
    notice["future_field"] = {"anything": True}
    assert validate_notice(notice, demo()) == []


def hub_object(**change):
    hub = {"attention": "glance", "hidden": False, "hidden_until": None, "acknowledged": False, "stale": False}
    hub.update(change)
    return hub


def test_a_notice_read_from_the_hub_carries_a_full_hub_object():
    notice = good("condition")
    notice["hub"] = hub_object(hidden=True, hidden_until="2026-12-10T19:30:00+01:00")
    assert validate_notice(notice, demo()) == []


@pytest.mark.parametrize("change, message", [
    ({"attention": "loud"}, "hub.attention"),
    ({"hidden": "no"}, "hub.hidden"),
    ({"hidden_until": "tomorrow"}, "hub.hidden_until"),
])
def test_a_wrong_hub_object_is_refused(change, message):
    notice = good("condition")
    notice["hub"] = hub_object(**change)
    assert any(message in e for e in validate_notice(notice, demo()))


def test_a_hub_object_without_one_of_its_five_keys_is_refused():
    notice = good("condition")
    notice["hub"] = hub_object()
    del notice["hub"]["stale"]
    assert any("hub: 'stale' is a required" in e for e in validate_notice(notice, demo()))


def test_a_notice_without_a_hub_object_is_still_valid():
    assert "hub" not in good("condition")
    assert validate_notice(good("condition"), demo()) == []


def test_a_hub_object_with_an_unknown_key_is_valid():
    notice = good("condition")
    notice["hub"] = hub_object(future="anything")
    assert validate_notice(notice, demo()) == []


def test_schema_errors_come_alone():
    notice = good("condition")
    notice.update(updated="yesterday", attention="interrupt")
    errors = validate_notice(notice, demo())
    assert errors and not any("ceiling" in e for e in errors)


def test_the_later_copy_wins_and_a_late_older_one_is_dropped():
    old, new = good("condition"), good("condition")
    new.update(updated="2026-12-10T19:10:00+01:00", revision=4)
    assert newer(old, new) is new and newer(new, old) is new


def test_the_same_moment_in_another_offset_is_the_same_moment():
    a, b = good("condition"), good("condition")
    b.update(updated="2026-12-10T18:05:00Z", revision=4)
    assert newer(a, b) is b and newer(b, a) is b


def test_equal_updated_the_higher_revision_wins():
    a, b = good("condition"), good("condition")
    b.update(revision=a["revision"] + 1)
    assert newer(a, b) is b and newer(b, a) is b


def test_notice_id():
    assert notice_id("climate-air.co2_high", {"type": "room", "key": "living_room"}) == "climate-air.co2_high/room:living_room"
    assert notice_id("weather.warning", {"type": "home"}) == "weather.warning"


@pytest.mark.parametrize("action", ["hide", "seen"])
def test_a_hide_belongs_to_one_episode(action):
    notice = good("condition")
    r = receipt_for(action, notice, at=notice["since"])
    r.pop("since")
    assert validate_receipt(r, notice)
    assert not validate_receipt({**r, "since": notice["since"]}, notice)
    assert validate_receipt({**r, "since": notice["since"], "revision": notice["revision"] + 1}, notice)
    assert validate_receipt({**r, "since": "2026-12-10T14:00:00Z"}, notice)


def test_every_fixture_receipt_is_valid_for_its_notice():
    notices = {n["id"]: n for n in map(good, ["condition", "event", "reminder", "activity", "suggestion", "question"])}
    for response, receipt in json.loads((FIX / "receipts.json").read_text()).items():
        assert validate_receipt(receipt, notices[receipt["id"]]) == [], response


@pytest.mark.parametrize("response, name, ok", [
    ("dismiss", "condition", True), ("dismiss", "event", False),
    ("acknowledge", "event", True), ("snooze", "suggestion", True),
    ("useful", "suggestion", True), ("useful", "condition", False),
    ("answer", "question", True), ("answer", "condition", False),
    ("presented", "condition", False),
    ("mute", "activity", True),
    ("acknowledge", "activity", True), ("acknowledge", "condition", False),
    ("snooze", "condition", True), ("snooze", "event", False),
    ("wrong", "suggestion", True), ("not_useful", "event", False),
    ("presented", "event", True),
])
def test_which_response_fits_which_class(response, name, ok):
    notice = good(name)
    receipt = receipt_for(response, notice, at="2026-12-10T19:10:00+01:00")
    if response == "answer":
        receipt["value"] = "printer"
    if response == "snooze":
        receipt["until"] = "2026-12-10T19:25:00+01:00"
    errors = validate_receipt(receipt, notice)
    assert (errors == []) is ok
    if not ok:
        assert any("does not apply" in e for e in errors)


def test_an_alarm_may_be_acknowledged_whatever_its_class():
    notice = good("condition")
    notice["attention"] = "alarm"
    assert validate_receipt(receipt_for("acknowledge", notice), notice) == []


def test_presented_needs_an_attention_that_interrupts():
    notice = good("condition")
    assert validate_receipt(receipt_for("presented", notice), notice) != []
    notice["attention"] = "interrupt"
    assert validate_receipt(receipt_for("presented", notice), notice) == []


def test_an_answer_must_be_one_of_the_options():
    notice = good("question")
    assert validate_receipt(receipt_for("answer", notice, value="toaster"), notice) != []
    assert any("options" in e for e in validate_receipt(receipt_for("answer", notice, value="toaster"), notice))
    assert validate_receipt(receipt_for("answer", notice, value="heater"), notice) == []


def test_an_answer_needs_a_value_and_other_responses_take_none():
    question = good("question")
    receipt = receipt_for("answer", question)
    del receipt["value"]
    assert any("value" in e for e in validate_receipt(receipt, question))
    suggestion = good("suggestion")
    assert any("value" in e for e in validate_receipt(receipt_for("useful", suggestion, value="x"), suggestion))


def test_a_receipt_for_an_event_names_its_occurrence():
    event = good("event")
    missing = receipt_for("acknowledge", event)
    del missing["occurrence"]
    assert any("occurrence" in e for e in validate_receipt(missing, event))
    assert any("occurrence" in e for e in validate_receipt(receipt_for("acknowledge", event, occurrence="run-0001"), event))
    assert validate_receipt(receipt_for("acknowledge", event), event) == []


def test_a_receipt_for_another_notice_is_refused():
    event = good("event")
    errors = validate_receipt(receipt_for("acknowledge", event, id="demo-sensor.cycle_finished/device:other"), event)
    assert any("id" in e for e in errors)


def test_snooze_needs_until_in_the_future_of_at():
    notice = good("reminder")
    ok = receipt_for("snooze", notice)
    assert validate_receipt(ok, notice) == []
    past = receipt_for("snooze", notice, until=ok["at"])
    assert any("until" in e for e in validate_receipt(past, notice))
    earlier = receipt_for("snooze", notice, until="2026-12-12T08:00:00+01:00")
    assert any("until" in e for e in validate_receipt(earlier, notice))


def test_until_belongs_to_snooze_only():
    notice = good("condition")
    receipt = receipt_for("dismiss", notice, until="2026-12-10T20:00:00+01:00")
    assert any("until" in e for e in validate_receipt(receipt, notice))


def test_a_receipt_ignores_fields_it_does_not_know_and_refuses_a_wrong_timestamp():
    notice = good("condition")
    assert validate_receipt(receipt_for("dismiss", notice, future="x"), notice) == []
    assert any("time zone" in e for e in validate_receipt(receipt_for("dismiss", notice, at="2026-12-10T19:06:00"), notice))
    shrug = receipt_for("dismiss", notice)
    shrug["response"] = "shrug"
    assert any("response" in e for e in validate_receipt(shrug, notice))


def catalog_copy(tmp_path):
    shutil.copytree(CAT, tmp_path / "cat")
    return tmp_path / "cat/components/demo-sensor"


def test_the_demo_examples_are_checked_against_the_kinds(tmp_path):
    assert cc.check_component(DEMO / "component.yaml") == []
    component = catalog_copy(tmp_path)
    file = component / "notices/examples/co2_high.json"
    example = json.loads(file.read_text())
    example["attention"] = "alarm"
    file.write_text(json.dumps(example))
    errors = cc.check_component(component / "component.yaml")
    assert any("co2_high.json" in e and "ceiling" in e for e in errors)


def test_an_example_that_is_not_json_is_reported(tmp_path):
    component = catalog_copy(tmp_path)
    (component / "notices/examples/broken.json").write_text("{nope")
    assert any("broken.json" in e for e in cc.check_component(component / "component.yaml"))


@pytest.mark.parametrize("field", ["since", "updated"])
def test_an_impossible_date_is_a_problem_not_a_crash(field):
    notice = good("condition")
    notice[field] = "2026-13-45T19:55:00+01:00"
    assert any(field in e and "real date" in e for e in validate_notice(notice, demo()))


def test_an_impossible_expires_is_a_problem_not_a_crash():
    notice = good("event")
    notice["time"]["expires"] = "2026-13-45T19:55:00+01:00"
    assert any("time.expires" in e and "real date" in e for e in validate_notice(notice, demo()))


def test_an_impossible_until_or_at_is_a_problem_not_a_crash():
    notice = good("reminder")
    errors = validate_receipt(receipt_for("snooze", notice, until="2026-13-45T19:55:00+01:00"), notice)
    assert any("until" in e and "real date" in e for e in errors)
    errors = validate_receipt(receipt_for("snooze", notice, at="2026-02-30T19:55:00+01:00"), notice)
    assert any("at" in e and "real date" in e for e in errors)


def test_a_bad_example_file_is_an_error_not_an_exception(tmp_path):
    component = catalog_copy(tmp_path)
    file = component / "notices/examples/co2_high.json"
    example = json.loads(file.read_text())
    example["time"]["stale_after"] = "2026-13-45T19:55:00+01:00"
    file.write_text(json.dumps(example))
    errors = cc.check_component(component / "component.yaml")
    assert any("co2_high.json" in e and "real date" in e for e in errors)


def test_problems_name_the_notice():
    notice = good("condition")
    notice.update(severity="info")
    assert all(e.startswith(notice["id"]) for e in validate_notice(notice, demo()))
    notice["updated"] = "yesterday"
    assert all(e.startswith(notice["id"]) for e in validate_notice(notice, demo()))


@pytest.mark.parametrize("change, message", [
    (lambda n: n["actions"].append({"id": "teleport", "type": "open", "page": "x"}), "unknown action"),
    (lambda n: n["actions"][0].update(type="act", run="script.x"), "type"),
    (lambda n: n["actions"][1].update(run="script.other"), "run"),
    (lambda n: n["actions"][1].update(action="awnings.retract"), "exactly one of action and run"),
    (lambda n: n.update(action_state={"id": "nothing", "status": "pending"}), "action_state"),
])
def test_actions_follow_the_kind_and_the_design(change, message):
    notice = good("condition")
    change(notice)
    assert any(message in e for e in validate_notice(notice, demo()))


def test_an_action_state_naming_an_action_is_valid():
    notice = good("condition")
    notice["action_state"] = {"id": "ventilated", "status": "pending"}
    assert validate_notice(notice, demo()) == []


def test_an_answer_action_is_only_on_a_question():
    notice = good("condition")
    notice["actions"].append(good("question")["actions"][0])
    errors = validate_notice(notice, demo())
    assert any("only on a question" in e for e in errors)


def test_a_question_with_one_option_is_refused_by_the_schema():
    notice = good("question")
    del notice["actions"][0]["options"][1]
    assert any("options" in e for e in validate_notice(notice, demo()))


@pytest.mark.parametrize("name", ["event", "reminder"])
def test_an_event_or_a_reminder_without_occurrence_is_refused(name):
    notice = good(name)
    notice["occurrence"] = None
    assert any("occurrence is required for a" in e and name in e for e in validate_notice(notice, demo()))


def test_an_unknown_key_under_time_is_ignored():
    notice = good("condition")
    notice["time"]["note"] = "later"
    assert validate_notice(notice, demo()) == []


@pytest.mark.parametrize("field, value", [
    ("class", "incident"), ("status", "paused"), ("severity", "fatal"), ("attention", "shout"),
    ("certainty", "rumour"), ("subject.type", "garage"), ("actions.0.type", "call"), ("actions.1.style", "loud"),
    ("actions.1.confirmation", "twice"), ("action_state", {"id": "ventilated", "status": "queued"}),
])
def test_an_enumeration_value_a_consumer_does_not_know_is_refused(field, value):
    """SPEC-076: a consumer drops and logs such a notice; the validator refuses it while unknown fields pass."""
    notice = good("condition")
    *path, last = field.split(".")
    target = notice
    for part in path:
        target = target[int(part)] if part.isdigit() else target[part]
    target[last] = value
    shown = value["status"] if isinstance(value, dict) else value
    assert any(shown in e for e in validate_notice(notice, demo()))


def test_supersedes_names_notice_ids():
    notice = good("condition")
    notice["supersedes"] = ["Not An Id"]
    assert any("supersedes.0" in e for e in validate_notice(notice, demo()))
    notice["supersedes"] = ["demo-sensor.sensor_stale/device:sensor.workshop_co2"]
    assert validate_notice(notice, demo()) == []


@pytest.mark.parametrize("action, message", [
    ({"id": "open", "type": "open"}, "page"),
    ({"id": "open", "type": "open", "page": 3}, "actions.0.page"),
    ({"id": "open", "type": "open", "page": "air", "sheet": ""}, "actions.0.sheet"),
    ({"id": "go", "type": "act", "run": "not a script"}, "actions.0.run"),
    ({"id": "go", "type": "act", "action": "Not.An.Action"}, "actions.0.action"),
    ({"id": "go", "type": "act", "run": "script.x", "confirmation": "maybe"}, "actions.0.confirmation"),
])
def test_the_notice_schema_types_the_action_fields(action, message):
    notice = good("condition")
    notice["actions"][0] = action
    assert any(message in e for e in validate_notice(notice, demo()))


def test_confirmation_is_only_on_an_act_action_in_a_notice():
    notice = good("condition")
    notice["actions"][0]["confirmation"] = "none"
    assert any("actions.0" in e for e in validate_notice(notice, demo()))


def test_confirmation_is_only_on_an_act_action_in_a_kind(tmp_path):
    component, manifest = copy_of_demo(tmp_path, lambda data: kind_named(data, "co2_high")["actions"][0].update(confirmation="none"))
    with pytest.raises(ValueError, match="actions"):
        load_notices(component, manifest, CAT)


def test_an_unknown_action_field_is_ignored():
    notice = good("condition")
    notice["actions"][0]["future"] = True
    assert validate_notice(notice, demo()) == []


def with_confirmation(value):
    def change(data):
        action = kind_named(data, "co2_high")["actions"][1]
        if value is None:
            action.pop("confirmation", None)
        else:
            action["confirmation"] = value
    return change


@pytest.mark.parametrize("value, ok", [("none", True), ("confirm", True), (None, True), ("yes", False), ("ask first", False)])
def test_a_kind_confirmation_is_none_or_confirm(tmp_path, value, ok):
    component, manifest = copy_of_demo(tmp_path, with_confirmation(value))
    if ok:
        load_notices(component, manifest, CAT)
    else:
        with pytest.raises(ValueError, match="confirmation"):
            load_notices(component, manifest, CAT)


def test_a_kind_action_has_no_target(tmp_path):
    component, manifest = copy_of_demo(tmp_path, lambda data: kind_named(data, "co2_high")["actions"][1].update(target="cover.x"))
    with pytest.raises(ValueError, match="target"):
        load_notices(component, manifest, CAT)


@pytest.mark.parametrize("kind_value, notice_value, ok", [
    (None, None, True), (None, "none", True), ("none", None, True),
    ("confirm", "confirm", True), ("confirm", None, False), (None, "confirm", False),
])
def test_a_notice_action_confirmation_equals_the_kinds_absent_meaning_none(kind_value, notice_value, ok):
    kinds = demo()
    if kind_value:
        kinds["demo-sensor.co2_high"]["actions"][1]["confirmation"] = kind_value
    notice = good("condition")
    if notice_value:
        notice["actions"][1]["confirmation"] = notice_value
    errors = validate_notice(notice, kinds)
    assert (errors == []) is ok
    if not ok:
        assert any("confirmation" in e for e in errors)


@pytest.mark.parametrize("field, value", [("page", "status"), ("sheet", "detail")])
def test_a_notice_open_action_page_and_sheet_equal_the_kinds(field, value):
    notice = good("condition")
    notice["actions"][0][field] = value
    assert any(f"'open' {field}" in e for e in validate_notice(notice, demo()))


@pytest.mark.parametrize("updated", ["2026-12-10T19:05:00", "not a date", "2026-13-45T19:05:00+01:00"])
def test_newer_refuses_an_updated_without_a_valid_offset(updated):
    good_one, bad = good("condition"), good("condition")
    bad["updated"] = updated
    for a, b in ((good_one, bad), (bad, good_one), (bad, bad)):
        with pytest.raises(ValueError, match=re.escape(bad["id"])):
            newer(a, b)


def stale():
    return json.loads((DEMO / "notices/examples/sensor_stale.json").read_text())


def test_an_observed_state_fact_is_valid():
    assert validate_notice(stale(), demo()) == []


def test_rendered_text_with_only_a_state_fact_is_allowed():
    notice = stale()
    notice["text"] = {"title": "Sensor silent", "body": "No readings since 18:00.", "lang": "en"}
    assert validate_notice(notice, demo()) == []


@pytest.mark.parametrize("change, message", [
    (lambda n: n["facts"][0].update(quantity="co2"), "facts.0.value"),
    (lambda n: n["facts"][0].pop("entity"), "entity"),
    (lambda n: n["facts"][0].update(quantity="co2", value=3, entity="sensor.x"), "quantity"),
    (lambda n: n["facts"].append({"role": "state", "entity": "sensor.x", "value": "x" * 201}), "facts.1.value"),
])
def test_a_wrong_fact_is_refused(change, message):
    notice = stale()
    change(notice)
    assert any(message in e for e in validate_notice(notice, demo()))


def test_a_measurement_with_a_string_value_is_refused():
    notice = good("condition")
    notice["facts"][0]["value"] = "high"
    assert any("facts.0" in e for e in validate_notice(notice, demo()))


def test_a_fact_with_neither_quantity_nor_entity_is_refused():
    notice = stale()
    del notice["facts"][0]["entity"]
    assert any("entity" in e for e in validate_notice(notice, demo()))


def test_a_fact_must_agree_with_the_kinds_quantity_for_its_role():
    notice = good("condition")
    notice["facts"][0]["quantity"] = "temperature"
    assert any("the kind declares 'co2'" in e for e in validate_notice(notice, demo()))
    notice = stale()
    notice["facts"][0].update(quantity="co2", value=1)
    assert any("the kind declares None" in e for e in validate_notice(notice, demo()))


def test_a_fact_of_a_role_the_kind_does_not_declare_is_allowed():
    notice = stale()
    notice["facts"].append({"role": "extra", "entity": "sensor.x", "value": True})
    assert validate_notice(notice, demo()) == []


def test_a_kind_fact_without_quantity_loads_and_a_wrong_quantity_still_fails(tmp_path):
    assert demo()["demo-sensor.sensor_stale"]["facts"] == [{"role": "state"}]
    component, manifest = copy_of_demo(tmp_path, lambda data: kind_named(data, "sensor_stale").update(facts=[{"role": "state", "quantity": "radon"}]))
    with pytest.raises(ValueError, match="unknown quantity"):
        load_notices(component, manifest, CAT)


def _demo_manifest_in(tmp_path, **changes):
    """The fixture catalog copied to tmp_path with the demo manifest edited; returns its component.yaml."""
    shutil.copytree(CAT, tmp_path / "cat")
    path = tmp_path / "cat/components/demo-sensor/component.yaml"
    data = yaml.safe_load(path.read_text())
    data.update(changes)
    path.write_text(yaml.safe_dump(data, sort_keys=False))
    return path


def test_every_manifest_still_passes_the_typed_schema():
    for path in sorted((REPO / "components").glob("*/component.yaml")):
        assert cc._schema_errors("component", yaml.safe_load(path.read_text()), str(path)) == []


def test_climate_air_says_what_its_air_entities_measure():
    entities = yaml.safe_load((REPO / "components/climate-air/component.yaml").read_text())["provides"]["entities"]
    measured = {e["quantity"] for e in entities if "quantity" in e}
    assert {"co2", "pm2_5", "voc", "nox", "temperature", "humidity"} <= measured
    assert all(e["subject"] == "room" for e in entities if "quantity" in e)


def test_an_unknown_quantity_on_an_entity_is_reported(tmp_path):
    path = _demo_manifest_in(tmp_path, provides={"entities": [{"id": "sensor.x", "quantity": "radon", "subject": "room"}]})
    assert any("radon" in e for e in cc.check_component(path))


def test_a_known_quantity_on_an_entity_and_a_consumed_entry_passes(tmp_path):
    path = _demo_manifest_in(tmp_path, provides={"entities": [{"id": "sensor.x", "quantity": "co2", "subject": "room"},
                                                              {"id": "script.demo_sensor_ventilated"}]},
                             consumes=[{"id": "sensor.y", "quantity": "temperature", "subject": "home"}])
    assert cc.check_component(path) == []


def test_an_unknown_quantity_on_a_consumed_entry_is_reported(tmp_path):
    path = _demo_manifest_in(tmp_path, consumes=[{"id": "sensor.y", "quantity": "radon"}])
    assert any("radon" in e for e in cc.check_component(path))


def test_a_catalog_without_quantities_skips_the_vocabulary_check(tmp_path):
    path = _demo_manifest_in(tmp_path, provides={"entities": [{"id": "sensor.x", "quantity": "radon"}]})
    shutil.rmtree(path.parents[2] / "quantities")
    assert not any("radon" in e for e in cc.check_component(path))


def test_a_subject_outside_the_list_is_refused():
    manifest = yaml.safe_load((DEMO / "component.yaml").read_text())
    manifest["provides"] = {"entities": [{"id": "sensor.x", "subject": "garage"}]}
    assert cc._schema_errors("component", manifest, "x")


def test_a_provides_that_is_a_list_is_refused():
    manifest = yaml.safe_load((DEMO / "component.yaml").read_text())
    assert cc._schema_errors("component", {**manifest, "provides": []}, "x")


# --- staying in step with the component (SPEC-076, design rules 1 to 3 and 6) ---


def references(tmp_path, manifest_change=None, kind_change=None, catalog=CAT):
    """check_references on a copy of the demo; the changes edit its manifest and its co2_high kind."""
    component, manifest = copy_of_demo(tmp_path, (lambda data: kind_change(kind_named(data, "co2_high"))) if kind_change else None)
    kinds = load_notices(component, manifest, catalog)
    if manifest_change:
        manifest_change(manifest)
    return check_references(manifest, kinds, catalog)


def test_the_demo_references_hold(tmp_path):
    assert references(tmp_path) == []


def test_a_fact_needs_an_entity_of_that_quantity_in_the_manifest(tmp_path):
    def strip(manifest):
        for entry in [*manifest["provides"]["entities"], *manifest.get("consumes", [])]:
            if entry.get("quantity") == "co2":
                del entry["quantity"]
    errors = references(tmp_path, strip)
    assert any("demo-sensor.co2_high" in e and "co2" in e and "no entity" in e for e in errors)
    assert not any("sensor_stale" in e for e in errors)  # an observed state needs no entity of a quantity


@pytest.mark.parametrize("where", ["upstream", "consumes"])
def test_a_quantity_may_come_from_upstream_or_a_consumed_entry(tmp_path, where):
    def move(manifest):
        manifest["provides"]["entities"] = [e for e in manifest["provides"]["entities"] if e.get("quantity") != "co2"]
        entry = {"id": "sensor.outside", "quantity": "co2", "subject": "home"}
        if where == "upstream":
            manifest["provides"]["upstream"] = [entry]
        else:
            manifest["consumes"] = [{"component": "weather", **entry}]
    assert references(tmp_path, move) == []


def test_a_run_script_must_be_provided_by_the_component(tmp_path):
    def drop(manifest):
        manifest["provides"]["entities"] = [e for e in manifest["provides"]["entities"] if e["id"] != "script.demo_sensor_ventilated"]
    errors = references(tmp_path, drop)
    assert any("script.demo_sensor_ventilated" in e and "provides" in e for e in errors)


@pytest.mark.parametrize("run, ok", [("script.kitchen_ventilated", True), ("script.ventilated", False), ("script.kitchen_ventilated_now", False)])
def test_a_provided_script_with_a_placeholder_matches(tmp_path, run, ok):
    def rename(manifest):
        for entry in manifest["provides"]["entities"]:
            if entry["id"] == "script.demo_sensor_ventilated":
                entry["id"] = "script.<prefix>_ventilated"
    assert (references(tmp_path, rename, lambda k: k["actions"][1].update(run=run)) == []) is ok


def test_another_components_action_must_be_consumed(tmp_path):
    kind = lambda k: k["actions"].append({"id": "retract", "type": "act", "action": "awnings.retract"})  # noqa: E731
    errors = references(tmp_path, kind_change=kind, catalog=REPO)
    assert any("awnings.retract" in e and "consumes" in e for e in errors)
    consume = lambda m: m.update(consumes=[{"component": "awnings", "id": "cover.<awning>", "via": "retract"}])  # noqa: E731
    assert references(tmp_path / "again", consume, kind, catalog=REPO) == []


def test_an_action_of_the_components_own_needs_no_consumes(tmp_path):
    manifest = {"id": "awnings", "provides": {"entities": []}}
    kinds = {"awnings.x": {"id": "awnings.x", "actions": [{"id": "a", "type": "act", "action": "awnings.retract"}]}}
    assert check_references(manifest, kinds, REPO) == []


def test_a_consumed_component_must_exist_in_the_catalog():
    manifest = {"id": "demo-sensor", "consumes": [{"component": "ghost", "id": "x"}]}
    kinds = {"demo-sensor.x": {"id": "demo-sensor.x", "actions": [{"id": "a", "type": "act", "action": "ghost.go"}]}}
    assert any("ghost" in e and "catalog" in e for e in check_references(manifest, kinds, CAT))


def test_check_component_reports_a_broken_reference(tmp_path):
    path = _demo_manifest_in(tmp_path, provides={"entities": [{"id": "sensor.x", "quantity": "temperature"}]})
    errors = cc.check_component(path)
    assert any("demo-sensor.co2_high" in e and "no entity" in e for e in errors)


@pytest.mark.parametrize("change, breaking", [
    (lambda k: k.pop("demo-sensor.co2_high"), True),
    (lambda k: k["demo-sensor.co2_high"].update({"class": "event"}), True),
    (lambda k: k["demo-sensor.co2_high"].update(subject="home"), True),
    (lambda k: k["demo-sensor.co2_high"].update(attention="interrupt"), True),
    (lambda k: k["demo-sensor.co2_high"].update(attention="silent"), False),
    (lambda k: k["demo-sensor.co2_high"]["reasons"].remove("rising"), True),
    (lambda k: k["demo-sensor.co2_high"]["reasons"].append("stuffy"), False),
    (lambda k: k["demo-sensor.co2_high"]["severity"].remove("critical"), True),
    (lambda k: k["demo-sensor.co2_high"]["severity"].append("info"), False),
    (lambda k: k["demo-sensor.co2_high"]["actions"].pop(0), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"].append({"id": "more", "type": "open", "page": "air"}), False),
    (lambda k: k.update({"demo-sensor.new": dict(k["demo-sensor.co2_high"], id="demo-sensor.new")}), False),
    (lambda k: k["demo-sensor.co2_high"].update(text={**k["demo-sensor.co2_high"]["text"], "title_key": "notice.x"}), True),
    (lambda k: k["demo-sensor.co2_high"]["facts"].pop(), True),
    (lambda k: k["demo-sensor.co2_high"]["facts"][0].update(quantity="temperature"), True),
    (lambda k: k["demo-sensor.co2_high"]["facts"].append({"role": "outside", "quantity": "temperature"}), False),
    (lambda k: k["demo-sensor.co2_high"]["certainty"].append("inferred"), False),
    (lambda k: k["demo-sensor.co2_high"].update(certainty=["inferred"]), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"][1].update(run="script.demo_sensor_other"), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"][1].update(type="open"), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"][1].update(action="awnings.retract"), True),
    (lambda k: k["demo-sensor.co2_high"].update(revision=2), False),
    (lambda k: k["demo-sensor.what_is_this"]["actions"][0]["options"].pop(), True),
    (lambda k: k["demo-sensor.what_is_this"]["actions"][0]["options"].append(
        {"value": "oven", "label_key": "notice.what_is_this.option.oven"}), False),
    (lambda k: k["demo-sensor.co2_high"].update(attention_legacy={"key": "co2", "label_key": "l", "icon": "i"}), False),
    (lambda k: k["demo-sensor.co2_high"].update(attention_legacy=None), False),
    (lambda k: k["demo-sensor.co2_high"].update(stability="experimental"), True),
    (lambda k: k["demo-sensor.filter_due"].update(stability="experimental"), True),
    (lambda k: k["demo-sensor.filter_due"].update(stability="stable"), False),
    (lambda k: k["demo-sensor.co2_high"].update(stability="additive-only"), False),
    (lambda k: k["demo-sensor.what_is_this"]["actions"][0]["options"][0].update(label_key="notice.what_is_this.option.printer_3d"), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"][0].update(page="status"), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"][0].update(sheet="detail"), True),
    (lambda k: k["demo-sensor.co2_high"]["actions"][1].update(confirmation="confirm"), False),
    (lambda k: k["demo-sensor.co2_high"]["actions"][1].update(confirmation="none"), False),
])
def test_what_counts_as_a_breaking_change(change, breaking):
    old = demo()
    old["demo-sensor.what_is_this"]["stability"] = "stable"  # the question kind is experimental in the fixture
    new = copy.deepcopy(old)
    change(new)
    assert bool(breaking_changes(old, new)) is breaking


@pytest.mark.parametrize("after, breaking", [("none", True), (None, True), ("confirm", False)])
def test_a_weakened_confirmation_is_breaking(after, breaking):
    old = demo()
    old["demo-sensor.co2_high"]["actions"][1]["confirmation"] = "confirm"
    new = copy.deepcopy(old)
    if after is None:
        new["demo-sensor.co2_high"]["actions"][1].pop("confirmation")
    else:
        new["demo-sensor.co2_high"]["actions"][1]["confirmation"] = after
    lines = breaking_changes(old, new)
    assert bool(lines) is breaking
    if breaking:
        assert lines == ["demo-sensor.co2_high: action 'ventilated' no longer asks for confirmation"]


def test_a_stability_demotion_names_both_levels():
    old, new = demo(), copy.deepcopy(demo())
    new["demo-sensor.filter_due"]["stability"] = "experimental"
    assert breaking_changes(old, new) == ["demo-sensor.filter_due: stability lowered from 'additive-only' to 'experimental'"]


def test_a_breaking_change_names_its_kind_first():
    old, new = demo(), copy.deepcopy(demo())
    new["demo-sensor.co2_high"]["reasons"].remove("rising")
    new.pop("demo-sensor.cycle_finished")
    lines = breaking_changes(old, new)
    assert len(lines) == 2 and all(line.startswith("demo-sensor.") for line in lines)
    assert any(line.startswith("demo-sensor.co2_high") and "rising" in line for line in lines)


def test_experimental_kinds_may_change_freely():
    old = demo()
    old["demo-sensor.co2_high"]["stability"] = "experimental"
    new = copy.deepcopy(old)
    new.pop("demo-sensor.co2_high")
    assert breaking_changes(old, new) == []


# --- the catalog index ---


def test_catalog_index_lists_each_components_kinds(tmp_path):
    shutil.copytree(CAT, tmp_path / "cat")
    (tmp_path / "cat/website/content").mkdir(parents=True)
    (tmp_path / "cat/website/content/publication.json").write_text('{"components": []}')
    notices = catalog_index.build(tmp_path / "cat")["components"]["demo-sensor"]["notices"]
    assert len(notices) == 7
    assert all(n.keys() == {"id", "class", "stability", "revision"} for n in notices)
    assert {"id": "demo-sensor.co2_high", "class": "condition", "stability": "stable", "revision": 1} in notices


def test_a_component_without_notices_has_an_empty_list():
    assert all(c["notices"] == [] for cid, c in catalog_index.build()["components"].items()
               if "notices" not in yaml.safe_load((REPO / "components" / cid / "component.yaml").read_text()))


def with_legacy_kinds(key):
    old = demo()
    old["demo-sensor.co2_high"]["attention_legacy"] = {"key": "co2", "label_key": "l", "icon": "i"}
    new = copy.deepcopy(old)
    new["demo-sensor.co2_high"]["attention_legacy"] = key and {"key": key, "label_key": "l", "icon": "i"}
    return old, new


@pytest.mark.parametrize("key, breaking", [("co2", False), ("air", True), (None, True)])
def test_a_changed_or_removed_attention_legacy_key_is_breaking(key, breaking):
    assert bool(breaking_changes(*with_legacy_kinds(key))) is breaking


# --- the enumerations the schemas share stay equal ---


def schema(name):
    return json.loads((REPO / f"schemas/{name}.schema.json").read_text())


def test_the_shared_enumerations_are_equal_across_schemas_and_code():
    kind = schema("notices")["$defs"]
    kind_props = kind["kind"]["properties"]
    kind_actions = {a["properties"]["type"]["const"]: a["properties"] for a in kind["action"]["oneOf"]}
    notice = schema("notice")["properties"]
    notice_action = notice["actions"]["items"]["properties"]
    component = schema("component")["$defs"]["meaning_entry"]["properties"]
    receipt = schema("receipt")["properties"]
    assert kind_props["class"]["enum"] == notice["class"]["enum"]
    assert kind_props["severity"]["items"]["enum"] == notice["severity"]["enum"]
    assert kind_props["attention"]["enum"] == notice["attention"]["enum"] == list(ATTENTION)
    assert kind_props["certainty"]["items"]["enum"] == notice["certainty"]["enum"]
    assert kind_props["subject"]["enum"] == notice["subject"]["properties"]["type"]["enum"] == component["subject"]["enum"]
    assert list(kind_actions) == notice_action["type"]["enum"]
    assert kind_actions["act"]["style"]["enum"] == notice_action["style"]["enum"]
    assert kind_actions["act"]["confirmation"]["enum"] == notice_action["confirmation"]["enum"]
    assert set(receipt["response"]["enum"]) == {*RESPONSE_CLASSES, "presented", "mute"}


def test_the_notice_id_and_timestamp_patterns_are_equal_in_notice_and_receipt():
    notice, receipt = schema("notice")["$defs"], schema("receipt")["$defs"]
    assert notice["notice_id"] == receipt["notice_id"]
    assert notice["timestamp"] == receipt["timestamp"]
    assert schema("notice")["properties"]["id"] == schema("receipt")["properties"]["id"] == {"$ref": "#/$defs/notice_id"}


# --- the catalog's producers (SPEC-078): every kind a component declares has an example that validates ---

def _declared_kinds():
    found = []
    for path in sorted((REPO / "components").glob("*/component.yaml")):
        manifest = yaml.safe_load(path.read_text())
        if "notices" in manifest:
            kinds = load_notices(path.parent, manifest, REPO)
            found += [(path.parent, kind_id, kinds) for kind_id in kinds]
    return found


def test_every_declared_kind_has_an_example_that_validates():
    seen = set()
    for component, kind_id, kinds in _declared_kinds():
        examples = [json.loads(f.read_text()) for f in sorted((component / "notices/examples").glob("*.json"))]
        mine = [e for e in examples if e.get("kind") == kind_id]
        assert mine, f"{component.name}: no example notice of {kind_id} in notices/examples/"
        for example in mine:
            assert validate_notice(example, kinds) == [], example["id"]
        seen.add(kind_id)
    assert {"climate-air.co2_high", "plants.dry", "weather.warning", "weather.wind",
            "ramka.charger", "ramka.contact_open", "ramka.dishwasher_rinse_aid", "awnings.wind"} <= seen


def test_the_climate_air_co2_example_is_the_producers_shape():
    example = json.loads((REPO / "components/climate-air/notices/examples/co2_high.json").read_text())
    assert example["id"] == "climate-air.co2_high/room:living_room"
    assert (example["class"], example["severity"], example["attention"], example["certainty"]) == (
        "condition", "warning", "glance", "observed")
    assert example["group"] == "climate-air.co2_high"
    assert set(example["text"]["vars"]) == {"room", "value", "limit"}
    assert {f["role"] for f in example["facts"]} == {"co2", "limit"}
    assert example["actions"] == [{"id": "open", "type": "open", "page": "air"}]


def test_restore_and_an_interrupts_acknowledgement_apply():
    base = {"id": "weather.warning", "revision": 2, "surface": "ramka", "at": "2026-12-11T09:00:00+01:00"}
    red = {"id": "weather.warning", "class": "condition", "attention": "interrupt"}
    assert validate_receipt({**base, "response": "acknowledge"}, red) == []
    assert validate_receipt({**base, "response": "restore"}, red) == []
    assert validate_receipt({**base, "response": "acknowledge"}, {**red, "attention": "glance"}) != []
    assert validate_receipt({**base, "response": "restore"}, {**red, "class": "event"}) != []
