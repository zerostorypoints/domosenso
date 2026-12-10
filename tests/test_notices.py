"""SPEC-074: the notices a component declares (`notices.yaml`)."""
import json
import re
import shutil
from pathlib import Path

import pytest
import yaml

import catalog_check as cc
from notices import ATTENTION, load_notices, newer, notice_id, validate_notice, validate_receipt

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


def test_a_reminder_may_have_no_occurrence():
    notice = good("reminder")
    notice["occurrence"] = None
    assert validate_notice(notice, demo()) == []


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
    path = _demo_manifest_in(tmp_path, provides={"entities": [{"id": "sensor.x", "quantity": "co2", "subject": "room"}]},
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
