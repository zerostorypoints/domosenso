import importlib.util
import json
import sys
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1] / "components/ble-reception/custom_components/domosenso_ble_reception/history.py"
spec = importlib.util.spec_from_file_location("ble_reception_history", SOURCE)
history_module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = history_module
spec.loader.exec_module(history_module)
History = history_module.History
parse_dump = history_module.parse_dump

WATCHES = {"first": {"label": "Alex", "selectors": ["watch-a", "alias-a"]},
           "second": {"label": "Sam", "selectors": ["watch-b"], "provisional": True}}
RECEIVERS = {"receiver-a": "living_room", "receiver-b": "living_room", "receiver-c": "office"}


def advert(receiver, *stamps):
    return {"scanner_address": receiver, "area_id": RECEIVERS[receiver], "scanner_sends_stamps": True,
            "hist_stamp": list(stamps), "hist_rssi": [-50] * len(stamps)}


def test_aliases_and_overlapping_polls_are_counted_once_per_receiver():
    dump = {"watch-a": {"adverts": {"a": advert("receiver-a", 108, 106, 95)}},
            "alias-a": {"adverts": {"b": advert("receiver-a", 108), "c": advert("receiver-b", 108)}}}
    history = History(WATCHES, RECEIVERS, now=1200, monotonic=100)
    snapshot = parse_dump(dump, WATCHES, RECEIVERS)
    history.record(snapshot, set(RECEIVERS), now=1210, monotonic=110)
    history.record(snapshot, set(RECEIVERS), now=1220, monotonic=120)
    report = history.report(1260)
    assert report["devices"][0]["counts"] == {"living_room": 3, "office": 0}
    assert report["devices"][0]["minutes"] == {"living_room": 1, "office": 0}
    assert report["devices"][1]["available"] is False
    assert report["devices"][1]["provisional"] is True
    assert "receiver-a" not in json.dumps(report)
    assert "alias-a" not in json.dumps(report)


def test_restart_resumes_and_reboot_drops_stale_cache():
    history = History(WATCHES, RECEIVERS, now=1200, monotonic=100)
    first = parse_dump({"watch-a": {"adverts": {"a": advert("receiver-a", 108)}}}, WATCHES, RECEIVERS)
    history.record(first, set(RECEIVERS), now=1210, monotonic=110)
    data = json.loads(json.dumps(history.checkpoint(1210, 110)))
    resumed = History(WATCHES, RECEIVERS, now=1214, monotonic=114, saved=data)
    second = parse_dump({"watch-a": {"adverts": {"a": advert("receiver-a", 116, 108)}}}, WATCHES, RECEIVERS)
    resumed.record(second, set(RECEIVERS), now=1220, monotonic=120)
    assert resumed.report(1260)["devices"][0]["counts"]["living_room"] == 2

    reboot = History(WATCHES, RECEIVERS, now=1225, monotonic=5, saved=resumed.checkpoint(1220, 120))
    fresh = parse_dump({"watch-a": {"adverts": {"a": advert("receiver-a", 8, 4)}}}, WATCHES, RECEIVERS)
    reboot.record(fresh, set(RECEIVERS), now=1230, monotonic=10)
    assert reboot.report(1260)["devices"][0]["counts"]["living_room"] == 3
    assert reboot.report(1260 + 15 * 86400)["devices"][0]["counts"]["living_room"] == 0
    assert not reboot.checkpoint(1260 + 15 * 86400, 15 * 86400)["minutes"]


def test_latest_window_uses_completed_minute_from_existing_checkpoint():
    history = History(WATCHES, RECEIVERS, now=1200, monotonic=100)
    both = {"watch-a": {"adverts": {}}, "watch-b": {"adverts": {}}}
    for tick in range(1200, 1320, 10):
        devices = both if tick != 1280 else {"watch-a": both["watch-a"]}
        if tick in (1210, 1270):
            devices = {**devices, "watch-a": {"adverts": {"a": advert("receiver-a", tick - 1101)}}}
        history.record(parse_dump(devices, WATCHES, RECEIVERS), set(RECEIVERS),
                       now=tick, monotonic=tick - 1100)
    data = json.loads(json.dumps(history.checkpoint(1310, 210)))
    resumed = History(WATCHES, RECEIVERS, now=1320, monotonic=220, saved=data)
    first, second = resumed.report(1320)["devices"]
    assert first["counts"]["living_room"] == 2
    assert first["latest_window"] == {
        "start": "1970-01-01T00:21:00+00:00", "end": "1970-01-01T00:22:00+00:00",
        "counts": {"living_room": 1, "office": 0}, "coverage_incomplete": False,
    }
    assert second["latest_window"]["coverage_incomplete"]
    empty = resumed.report(1380)["devices"][0]["latest_window"]
    assert empty["counts"] == {"living_room": 0, "office": 0}
    assert empty["coverage_incomplete"]


def test_partial_poll_records_gaps_and_keeps_zero_distinct_from_offline_area():
    history = History(WATCHES, RECEIVERS, now=1200, monotonic=100)
    dump = {"watch-a": {"adverts": {"a": advert("receiver-a", *range(112, 102, -1)),
                                     "bad": {"scanner_address": "receiver-b"}}}}
    snapshot = parse_dump(dump, WATCHES, RECEIVERS)
    history.record(snapshot, {"receiver-a", "receiver-b"}, now=1220, monotonic=120)
    history.record(None, set(), now=1250, monotonic=150)
    report = history.report(1260)
    assert report["coverage"]["successful_polls"] == 1
    assert report["coverage"]["expected_polls"] == 6
    assert report["coverage"]["incomplete_polls"] == 1
    assert report["coverage"]["incomplete_areas"] == ["living_room", "office"]
    assert report["devices"][0]["counts"] == {"living_room": 10, "office": 0}
    state = history.checkpoint(1260, 160)
    assert not any(key in json.dumps(state) for key in ("receiver-a", "watch-a", "alias-a"))


def test_ignores_foreign_unstamped_and_invalid_data():
    untrusted = advert("receiver-a", 109)
    untrusted["scanner_sends_stamps"] = False
    snapshot = parse_dump({"foreign": {"adverts": {"x": advert("receiver-a", 108)}},
                           "watch-a": {"adverts": {"x": untrusted}}, "watch-b": {"adverts": []}}, WATCHES, RECEIVERS)
    assert not snapshot.samples
    assert snapshot.incomplete == {"living_room", "office"}
    assert snapshot.available == {"first"}
    assert parse_dump([], WATCHES, RECEIVERS) is None


def test_missing_watch_marks_only_its_window_even_after_it_returns():
    history = History(WATCHES, RECEIVERS, now=1200, monotonic=100)
    latest = {"watch-a": {"adverts": {}}, "watch-b": {"adverts": {}}}
    for tick in (1200, 1210, 1220, 1230, 1240, 1250):
        cached = latest if tick != 1220 else {"watch-a": latest["watch-a"]}
        history.record(parse_dump(cached, WATCHES, RECEIVERS), set(RECEIVERS), now=tick, monotonic=tick-1100)
    report = history.report(1260)
    assert report["coverage"]["successful_polls"] == report["coverage"]["expected_polls"]
    assert not report["devices"][0]["coverage_incomplete"]
    assert report["devices"][1]["available"] and report["devices"][1]["coverage_incomplete"]
    assert report["devices"][1]["counts"]["office"] == 0


def test_full_receiver_history_requires_overlap_with_its_prior_samples():
    for previous, expected in [(102, 1), (109, 0)]:
        history = History(WATCHES, RECEIVERS, now=1200, monotonic=100)
        snapshot = parse_dump({"watch-a": {"adverts": {"x": advert("receiver-a", previous)}}}, WATCHES, RECEIVERS)
        history.record(snapshot, set(RECEIVERS), now=1210, monotonic=110)
        new = parse_dump({"watch-a": {"adverts": {"x": advert("receiver-a", *range(117, 107, -1))}}}, WATCHES, RECEIVERS)
        history.record(new, set(RECEIVERS), now=1220, monotonic=120)
        assert history.report(1260)["coverage"]["incomplete_polls"] == expected
