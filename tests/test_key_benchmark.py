"""The key benchmark's scoring (SPEC-095 Tests): published keys, relations, columns, targets."""
import datetime as dt
import importlib.util
from pathlib import Path

import numpy as np

spec = importlib.util.spec_from_file_location(
    "key_benchmark", Path(__file__).resolve().parents[1] / "components/live-sound/measure/key_benchmark.py")
kb = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kb)
from live_analysis import harmony  # noqa: E402  (path set by the module above)


def test_published_keys_parse():
    assert kb.code("C") == 0 and kb.code("Cm") == 12 and kb.code("Eb") == 3 and kb.code("F#m") == 18
    assert kb.code("Gb") == kb.code("F#")


def test_relations_follow_mirex():
    assert kb.relation(0, 0) == "same"
    assert kb.relation(7, 0) == "fifth" and kb.relation(5, 0) == "fifth"
    assert kb.relation(21, 0) == "relative" and kb.relation(0, 21) == "relative"   # Am / C
    assert kb.relation(12, 0) == "parallel"
    assert kb.relation(2, 0) is None and kb.relation(None, 0) is None


def _landscape(keys, until, step=4):
    chroma = "".join(harmony.chroma_chars(None) for _ in keys)
    return {"columns": len(keys), "column_s": step, "until": until.isoformat(), "key_ref": keys, "chroma_ref": chroma}


def test_columns_cut_the_window_and_score_a_track():
    until = dt.datetime(2026, 12, 17, 12, 0, 0, tzinfo=dt.timezone.utc)
    keys = [5, 5, None, None, 0, 0, 0, 0, 0, 0]          # 40 s; the window is the last 32 s
    land = _landscape(keys, until)
    t1 = until.timestamp()
    cols = kb.columns(land, t1 - 32, t1)
    assert [round(s) for s, _, _ in cols] == [4, 8, 12, 16, 20, 24, 28, 32]
    row = kb.score_track({"key": "C", "path": ["x"]}, cols, previous=None)
    assert row["first_s"] == 12 and row["carried"] == "C" and row["relation"] == "same"
    assert not row["carried_over"]


def test_a_key_from_the_last_track_is_carried_over():
    until = dt.datetime(2026, 12, 17, 12, 0, 0, tzinfo=dt.timezone.utc)
    land = _landscape([5, 5, 0, 0, 0, 0], until)
    cols = kb.columns(land, until.timestamp() - 24, until.timestamp())
    assert kb.score_track({"key": "C", "path": ["x"]}, cols, previous=5)["carried_over"]


def test_a_modulation_is_timed_from_where_it_happens():
    until = dt.datetime(2026, 12, 17, 12, 0, 0, tzinfo=dt.timezone.utc)
    land = _landscape([0] * 10 + [2] * 10, until)
    cols = kb.columns(land, until.timestamp() - 80, until.timestamp())
    row = kb.score_track({"key": "C", "modulations": [[30, "D"]], "path": ["x"]}, cols, previous=None)
    assert row["modulations"][0]["delay_s"] == 14     # the first D column ends at 44 s


def test_summary_has_the_spec_targets():
    rows = [{"relation": "same", "first_s": 10, "carried_over": False, "modulations": []},
            {"relation": "fifth", "first_s": 20, "carried_over": True, "modulations": [{"delay_s": 12}]},
            {"relation": None, "first_s": None, "carried_over": False, "modulations": []}]
    s = kb.summary(rows)
    assert s["right"] == 1 / 3 and s["right_or_close"] == 2 / 3 and s["median_first_s"] == 15
    assert s["carried_over"] == 1 and s["no_first_key"] == 1 and s["modulations_within_20s"] == "1/1"


def test_replay_runs_the_tracker_on_saved_chroma():
    c = np.zeros(12); c[[0, 4, 7]] = 1 / 3                # a C major triad
    cols = [(4.0 * (i + 1), None, c) for i in range(20)]
    keys = [k for _, k, _ in kb.replay(cols, harmony.REF_KEY)]
    assert keys[-1] is not None and keys[-1] % 12 in (0, 7, 9)


def test_a_column_that_began_before_the_track_is_not_its_own():
    until = dt.datetime(2026, 12, 17, 12, 0, 0, tzinfo=dt.timezone.utc)
    land = _landscape([5, 5, 0, 0], until)
    cols = kb.columns(land, until.timestamp() - 9, until.timestamp())    # t0 1 s into column 2
    assert [k for _, k, _ in cols] == [0, 0]
