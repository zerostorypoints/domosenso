"""The ramka component's shell scripts (installed as /config/shell/): photo picker and caption index."""
import fcntl
import json
import subprocess
import sys
import time
from pathlib import Path

import pytest
from PIL import Image

SHELL = Path(__file__).resolve().parent.parent / "components" / "ramka" / "shell"


def photo(path, size=(40, 30)):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, "teal").save(path, "JPEG")


def run(script, *args):
    result = subprocess.run([sys.executable, str(SHELL / script), *map(str, args)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
    return result


def test_index_lists_photos_with_event_and_size(tmp_path):
    root = tmp_path / "www" / "ramka"
    photo(root / "2026" / "07" / "lake-trip" / "a.jpg")
    photo(root / "2026" / "07" / "lake-trip" / "@eaDir" / "thumb.jpg")
    photo(root / "garden" / "b.JPG", (30, 40))
    (root / "garden" / "notes.txt").write_text("x")
    run("ramka_index.py", root)
    index = json.loads((root / "index.json").read_text(encoding="utf-8"))
    assert index["count"] == 2
    by_path = {p["path"]: p for p in index["photos"]}
    assert set(by_path) == {"2026/07/lake-trip/a.jpg", "garden/b.JPG"}
    assert by_path["2026/07/lake-trip/a.jpg"]["event"] == "lake-trip"
    assert (by_path["garden/b.JPG"]["width"], by_path["garden/b.JPG"]["height"]) == (30, 40)


def test_index_size_respects_exif_orientation(tmp_path):
    root = tmp_path / "www" / "ramka"
    for tag, name in ((1, "up"), (6, "rot90"), (8, "rot270"), (3, "rot180")):
        path = root / "e" / f"{name}.jpg"
        path.parent.mkdir(parents=True, exist_ok=True)
        exif = Image.Exif()
        exif[274] = tag
        Image.new("RGB", (40, 30), "teal").save(path, "JPEG", exif=exif)
    run("ramka_index.py", root)
    index = {p["path"]: p for p in json.loads((root / "index.json").read_text(encoding="utf-8"))["photos"]}
    size = lambda n: (index[f"e/{n}.jpg"]["width"], index[f"e/{n}.jpg"]["height"])
    assert size("up") == (40, 30) and size("rot180") == (40, 30)
    assert size("rot90") == (30, 40) and size("rot270") == (30, 40)


def test_pick_alternates_folders_and_refreshes_a_stale_index(tmp_path):
    root = tmp_path / "www" / "ramka"
    for n in range(3):
        photo(root / "lake-trip" / f"{n}.jpg")
        photo(root / "garden" / f"{n}.jpg")
    first = json.loads(run("ramka_pick.py", root, 2).stdout)
    assert first["folder"] in {"lake-trip", "garden"} and len(first["photos"]) == 2
    assert len(set(first["photos"])) == 2 and all(p.startswith(first["folder"] + "/") for p in first["photos"])
    assert (root / "index.json").is_file()  # built because no index knew the photos
    second = json.loads(run("ramka_pick.py", root, 2).stdout)
    assert second["folder"] != first["folder"]
    rotation = json.loads((tmp_path / "www" / ".ramka_rotation.json").read_text(encoding="utf-8"))
    assert rotation["recent"] == [first["folder"], second["folder"]]


def test_no_album_comes_again_before_half_of_the_photos_have_come(tmp_path):
    root = tmp_path / "www" / "ramka"
    names = [f"album {n}" for n in range(7)]
    for name in names:
        photo(root / name / "a.jpg")
    (tmp_path / "www" / ".ramka_last_pick").write_text("album 0")
    picks = [json.loads(run("ramka_pick.py", root, 1).stdout)["folder"] for _ in range(21)]
    assert set(picks) == set(names)
    assert all(len(set(picks[n:n + 4])) == 4 for n in range(18))  # seven photos: three rest
    assert not (tmp_path / "www" / ".ramka_last_pick").exists()


def test_pick_shows_every_photo_of_an_album_before_any_again(tmp_path):
    root = tmp_path / "www" / "ramka"
    for n in range(7):
        photo(root / "fale" / f"{n}.jpg")
    series = [json.loads(run("ramka_pick.py", root, 3).stdout)["photos"] for _ in range(3)]
    assert all(len(set(s)) == 3 for s in series)  # the third is filled up although one photo was left
    assert sorted((series[0] + series[1] + series[2])[:7]) == [f"fale/{n}.jpg" for n in range(7)]
    photo(root / "fale" / "new.jpg")  # a photo added since is drawn from at once
    rest = [p for _ in range(2) for p in json.loads(run("ramka_pick.py", root, 3).stdout)["photos"]]
    assert "fale/new.jpg" in rest


@pytest.fixture
def picker(monkeypatch):
    monkeypatch.syspath_prepend(str(SHELL))
    import ramka_pick
    return ramka_pick


def run_series(picker, folders, state, count, again, rounds):
    """The photos shown by `rounds` series, in order, as main() fills them."""
    out = []
    for _ in range(rounds):
        got = []
        while len(got) < count:
            folder, names = picker.draw(folders, state, count - len(got), again, len(got))
            if not names:
                break
            got += [(folder, n) for n in names]
        out.append(got)
    return out


@pytest.mark.parametrize("again", [100, 1000])
def test_a_photo_does_not_come_again_within_the_set_number(picker, again):
    folders = {"huge": [f"{n}.jpg" for n in range(1500)], **{f"small {n}": [f"{i}.jpg" for i in range(n + 1)] for n in range(40)}}
    shown = [p for s in run_series(picker, folders, picker.fresh_state({}, folders), 20, again, 400) for p in s]
    assert len(shown) == 8000
    last = {}
    for i, p in enumerate(shown):
        assert i - last.get(p, -99999) > again
        last[p] = i


def test_a_large_folder_comes_by_the_square_root_of_its_photos(picker):
    folders = {"huge": [f"{n}.jpg" for n in range(2500)], **{f"small {n}": [f"{i}.jpg" for i in range(100)] for n in range(45)}}
    shown = [p for s in run_series(picker, folders, picker.fresh_state({}, folders), 20, 1000, 1500) for p in s]
    share = sum(f == "huge" for f, _ in shown) / len(shown)
    assert 0.06 < share < 0.14  # 50 of 500 by the square root, 2500 of 7000 by its photos
    assert len({n for f, n in shown if f == "huge"}) == min(2500, sum(f == "huge" for f, _ in shown))  # all before one again


def test_a_few_photos_do_not_stop_the_series(picker):
    """The number is more than the home has: half of its photos rest, and a series never repeats one."""
    folders = {"a": ["1.jpg", "2.jpg", "3.jpg"], "b": ["1.jpg"]}
    series = run_series(picker, folders, picker.fresh_state({}, folders), 2, 5000, 50)
    assert all(len(set(s)) == 2 for s in series)
    shown = [p for s in series for p in s]
    assert all(len(set(shown[i:i + 3])) == 3 for i in range(98))
    assert [len(s) for s in run_series(picker, folders, picker.fresh_state({}, folders), 20, 5000, 3)] == [4, 4, 4]


def test_the_folders_shown_last_rest(picker):
    folders = {f"album {n}": [f"{i}.jpg" for i in range(90)] for n in range(12)}
    state = picker.fresh_state({}, folders)
    drawn = [picker.draw(folders, state, 5)[0] for _ in range(100)]
    assert all(len(set(drawn[i:i + 6])) == 6 for i in range(95))


def test_what_an_earlier_picker_showed_rests(picker):
    folders = {"a": [f"{n}.jpg" for n in range(6)], "b": ["1.jpg"]}
    state = picker.fresh_state({"photos": {"a": ["0.jpg", "1.jpg"], "b": ["1.jpg"]}, "turns": {"a": 1}, "last_event": "b"}, folders)
    folder, names = picker.draw(folders, state, 20)
    assert folder == "a" and sorted(names) == ["2.jpg", "3.jpg", "4.jpg", "5.jpg"]


def test_the_number_is_read_among_the_albums(picker):
    assert picker.options(["--again-after=300", "2026"]) == (300, ["2026"])
    assert picker.options(["2026"]) == (picker.AGAIN_AFTER, ["2026"])
    assert picker.options(["--again-after=x"]) == (picker.AGAIN_AFTER, [])


def test_a_series_is_filled_from_the_next_folders(tmp_path):
    root = tmp_path / "www" / "ramka"
    for folder in "abcd":
        for n in range(3):
            photo(root / folder / f"{n}.jpg")
    series = [json.loads(run("ramka_pick.py", root, 5, "--again-after=100").stdout) for _ in range(3)]
    assert all(len(set(s["photos"])) == 5 and s["photos"][0].startswith(s["folder"] + "/") for s in series)
    shown = [p for s in series for p in s["photos"]]
    assert all(len(set(shown[i:i + 7])) == 7 for i in range(9))  # twelve photos: six rest


def test_pick_without_photos(tmp_path):
    (tmp_path / "ramka").mkdir()
    assert json.loads(run("ramka_pick.py", tmp_path / "ramka").stdout) == {"event": "", "folder": "", "photos": []}


def test_pick_from_an_album(tmp_path):
    """With an album (a top-level folder), every photo comes from under it, at any depth."""
    root = tmp_path / "www" / "ramka"
    for n in range(3):
        photo(root / "2026" / "07" / "lake-trip" / f"{n}.jpg")
        photo(root / "2026" / "08" / "garden" / f"{n}.jpg")
        photo(root / "2025" / "beach" / f"{n}.jpg")
    for _ in range(4):
        picked = json.loads(run("ramka_pick.py", root, 3, "2026").stdout)
        assert picked["folder"].startswith("2026/") and len(picked["photos"]) == 3
        assert all(p.startswith("2026/") for p in picked["photos"])
    # An empty album argument is every folder, as without one.
    assert json.loads(run("ramka_pick.py", root, 1, "").stdout)["photos"]


def test_pick_from_several_albums(tmp_path):
    """Several albums: a folder is drawn from any of them, never from one not chosen."""
    root = tmp_path / "www" / "ramka"
    for name in ("2024 Kreta", "2025 Tallin", "2026 Bern"):
        photo(root / name / "a.jpg")
    seen = {json.loads(run("ramka_pick.py", root, 1, "2024 Kreta", "2026 Bern").stdout)["folder"] for _ in range(8)}
    assert seen == {"2024 Kreta", "2026 Bern"}
    # One of them gone: the rest; all of them gone: every folder.
    result = run("ramka_pick.py", root, 1, "2024 Kreta", "1999")
    assert json.loads(result.stdout)["folder"] == "2024 Kreta" and "album 1999 not found" in result.stderr
    result = run("ramka_pick.py", root, 1, "1999", "1998")
    assert json.loads(result.stdout)["photos"] and "using all" in result.stderr


def test_pick_from_a_missing_album_uses_all(tmp_path):
    root = tmp_path / "www" / "ramka"
    photo(root / "garden" / "a.jpg")
    result = run("ramka_pick.py", root, 5, "2026")
    assert json.loads(result.stdout)["photos"] == ["garden/a.jpg"]
    assert "album 2026 not found, using all" in result.stderr
    # A path out of the photo tree is not an album either.
    result = run("ramka_pick.py", root, 5, "../ramka")
    assert json.loads(result.stdout)["photos"] == ["garden/a.jpg"]
    assert "album ../ramka not found, using all" in result.stderr


def test_albums_lists_every_folder_with_photos_at_some_depth(tmp_path):
    root = tmp_path / "www" / "ramka"
    photo(root / "2026" / "07" / "lake-trip" / "a.jpg")
    photo(root / "Wakacje nad morzem" / "b.jpg")
    photo(root / "@eaDir" / "c.jpg")
    photo(root / ".hidden" / "d.jpg")
    (root / "empty" / "sub").mkdir(parents=True)
    photo(root / "loose.jpg")
    assert json.loads(run("ramka_pick.py", root, "--albums").stdout) == {
        "albums": ["2026", "2026/07", "2026/07/lake-trip", "Wakacje nad morzem"], "counts": [0, 0, 1, 1]}
    (tmp_path / "none").mkdir()
    assert json.loads(run("ramka_pick.py", tmp_path / "none", "--albums").stdout) == {"albums": [], "counts": []}


def _tree(root):
    for day in ("Day 1", "Day 2"):
        photo(root / "2025" / "Lisbon" / day / "a.jpg")
    photo(root / "2025" / "Porto" / "a.jpg")
    photo(root / "2026" / "Oslo" / "a.jpg")


def test_own_photos_are_one_more_turn(tmp_path):
    root = tmp_path / "www" / "ramka"
    photo(root / "A" / "a.jpg")
    photo(root / "A" / "B" / "b.jpg")
    picks = [json.loads(run("ramka_pick.py", root, 1).stdout)["folder"] for _ in range(4)]
    assert sorted(picks) == ["A", "A", "A/B", "A/B"] and all(a != b for a, b in zip(picks, picks[1:]))


def test_pick_from_a_branch_at_depth_two(tmp_path):
    root = tmp_path / "www" / "ramka"
    _tree(root)
    picks = {json.loads(run("ramka_pick.py", root, 1, "2025/Lisbon").stdout)["folder"] for _ in range(6)}
    assert picks == {"2025/Lisbon/Day 1", "2025/Lisbon/Day 2"}
    picks = {json.loads(run("ramka_pick.py", root, 1, "2025/Lisbon/Day 2", "2026").stdout)["folder"] for _ in range(6)}
    assert picks == {"2025/Lisbon/Day 2", "2026/Oslo"}


def test_an_old_rotation_file_is_read(tmp_path):
    root = tmp_path / "www" / "ramka"
    _tree(root)
    (tmp_path / "www" / ".ramka_rotation.json").write_text(json.dumps({
        "albums": ["2025"], "last_album": "2025", "events": {"2025": ["2025/Porto"]},
        "last_event": {"2025": "2025/Porto"}, "photos": {"2025/Porto": ["a.jpg"]}}))
    assert json.loads(run("ramka_pick.py", root, 1).stdout)["folder"] != "2025/Porto"  # its photo was shown
    rotation = json.loads((tmp_path / "www" / ".ramka_rotation.json").read_text(encoding="utf-8"))
    assert set(rotation) == {"photos", "shown", "recent", "looks"} and rotation["photos"]["2025/Porto"] == ["a.jpg"]


def test_a_level_by_level_rotation_file_is_read(tmp_path):
    root = tmp_path / "www" / "ramka"
    _tree(root)
    (tmp_path / "www" / ".ramka_rotation.json").write_text(json.dumps({
        "cycles": {"": ["2026"]}, "last": {"": "2026", "2026": "2026/Oslo"}, "photos": {}}))
    assert json.loads(run("ramka_pick.py", root, 1).stdout)["folder"] != "2026/Oslo"  # shown last


def _long(root):
    deep = root / "trip" / ("x" * 130) / ("y" * 130)  # 272 characters with the file
    photo(deep / "a.jpg")
    photo(root / "garden" / "b.jpg")
    return deep


def test_a_path_too_long_for_the_photo_helper_is_shown_through_a_short_name(tmp_path):
    root = tmp_path / "www" / "ramka"
    deep = _long(root)
    shown = {p for _ in range(4) for p in json.loads(run("ramka_pick.py", root, 1).stdout)["photos"]}
    [stand_in] = [p for p in shown if p != "garden/b.jpg"]
    assert stand_in.startswith("@ramka-long/") and len(stand_in) <= 255
    assert (root / stand_in).read_bytes() == (deep / "a.jpg").read_bytes()
    index = {e["path"]: e for e in json.loads((root / "index.json").read_text(encoding="utf-8"))["photos"]}
    assert index[stand_in]["folder"] == str((deep).relative_to(root)) and index[stand_in]["event"] == "y" * 130
    # The stand-in folder is no album and no event.
    assert json.loads(run("ramka_pick.py", root, "--albums").stdout)["albums"] == [
        "garden", "trip", "trip/" + "x" * 130, "trip/" + "x" * 130 + "/" + "y" * 130]


def test_a_stand_in_no_photo_needs_goes(tmp_path):
    root = tmp_path / "www" / "ramka"
    deep = _long(root)
    run("ramka_index.py", root)
    assert len(list((root / "@ramka-long" / "__pycache__").iterdir())) == 1
    (deep / "a.jpg").unlink()
    run("ramka_index.py", root)
    assert list((root / "@ramka-long" / "__pycache__").iterdir()) == []


# Photos from a folder outside www (ramka_source.py, SPEC-109).
def _source(tmp_path):
    """(photo_dir, source, state dir): the source holds two events, thumbnails and a loose photo."""
    source, state = tmp_path / "media" / "photos", tmp_path / "config"
    root = state / "www" / "ramka"
    root.mkdir(parents=True)
    for n in range(4):
        photo(source / "Wakacje" / "Babcia 'Zosia' i żółw" / f"{n}.jpg", (2400 + n, 1200))
    photo(source / "garden" / "b.JPG", (30, 40))
    photo(source / "garden" / "b.JPG.files" / "vcm_s_kf_m160_160x120.jpg")
    photo(source / "@eaDir" / "c.jpg")
    photo(source / "loose.jpg")
    return root, source, state


def _pick(root, source, state, count=2, *albums):
    result = run("ramka_source.py", "pick", root, source, state, count, *albums)
    return json.loads(result.stdout)


def _files(folder):
    return {str(p.relative_to(folder)): (p.stat().st_size, p.stat().st_mtime_ns) for p in folder.rglob("*")}


def _nested(top):
    """A folder with photos of its own beside a folder inside it, and one that only holds folders."""
    for name in ("2007/Paris/a.jpg", "2007/Paris/Sources/b.jpg", "garden/c.jpg"):
        photo(top / name)


def test_albums_count_the_photos_in_each_folder_itself(tmp_path):
    root = tmp_path / "www" / "ramka"
    _nested(root)
    photo(root / "2007/Paris/d.jpg")
    expected = {"albums": ["2007", "2007/Paris", "2007/Paris/Sources", "garden"], "counts": [0, 2, 1, 1]}
    assert json.loads(run("ramka_pick.py", root, "--albums").stdout) == expected
    assert json.loads(run("ramka_source.py", "albums", root, tmp_path).stdout) == expected


def test_pick_a_folders_own_photos_without_the_folders_inside(tmp_path):
    root = tmp_path / "www" / "ramka"
    _nested(root)
    pick = lambda *albums: run("ramka_pick.py", root, 5, "--again-after=0", *albums)
    assert json.loads(pick("2007/Paris/.").stdout)["photos"] == ["2007/Paris/a.jpg"]
    assert sorted(json.loads(pick("2007/Paris/.", "garden").stdout)["photos"]) == ["2007/Paris/a.jpg", "garden/c.jpg"]
    assert sorted(json.loads(pick("2007/Paris").stdout)["photos"]) == ["2007/Paris/Sources/b.jpg", "2007/Paris/a.jpg"]
    # A folder without photos of its own has none to give: said, and the rest counts.
    result = pick("2007/.", "garden")
    assert json.loads(result.stdout)["photos"] == ["garden/c.jpg"] and "album 2007/. not found" in result.stderr


def test_source_pick_a_folders_own_photos(tmp_path):
    root, source, state = _source(tmp_path)
    _nested(source)
    assert {_pick(root, source, state, 1, "2007/Paris/.")["folder"] for _ in range(6)} == {"2007/Paris"}


def test_source_index_lists_outside_www_and_reads_dates(tmp_path):
    root, source, state = _source(tmp_path)
    assert json.loads(run("ramka_source.py", "index", source, state).stdout) == {"photos": 5, "pending": 0}
    photos = json.loads((state / ".ramka_photos.json").read_text(encoding="utf-8"))["photos"]
    assert set(photos) == {f"Wakacje/Babcia 'Zosia' i żółw/{n}.jpg" for n in range(4)} | {"garden/b.JPG"}
    assert all(p["date"] for p in photos.values())
    assert list((state / "www").rglob("*.json")) == []
    assert json.loads(run("ramka_source.py", "albums", source, state).stdout) == {
        "albums": ["Wakacje", "Wakacje/Babcia 'Zosia' i żółw", "garden"], "counts": [0, 4, 1]}


def test_source_pick_copies_only_two_series_and_never_writes_to_the_source(tmp_path):
    root, source, state = _source(tmp_path)
    own = root / "own" / "keep.jpg"
    photo(own)  # a home that had its photos here before
    before = _files(source)
    for _ in range(6):
        picked = _pick(root, source, state)
        assert picked["photos"] and all(p.startswith("@series/__pycache__/") for p in picked["photos"])
        index = json.loads((root / "index.json").read_text(encoding="utf-8"))
        by_path = {p["path"]: p for p in index["photos"]}
        assert set(picked["photos"]) <= set(by_path) and len(by_path) <= 4
        assert {f"@series/__pycache__/{p.name}" for p in (root / "@series" / "__pycache__").iterdir()} == set(by_path)
        assert by_path[picked["photos"][0]]["folder"] == picked["folder"]
        with Image.open(root / picked["photos"][0]) as im:
            assert max(im.size) <= 1920
    assert own.is_file() and _files(source) == before
    assert not (state / "www" / ".ramka_rotation.json").exists() and (state / ".ramka_rotation.json").is_file()


def test_source_pick_keeps_photos_from_coming_again_and_respects_albums(tmp_path):
    root, source, state = _source(tmp_path)
    shown = [p for _ in range(12) for p in _pick(root, source, state, 1)["photos"]]
    assert len(shown) == 12 and all(len(set(shown[i:i + 3])) == 3 for i in range(10))  # five photos: two rest
    assert {_pick(root, source, state, 1, "garden")["folder"] for _ in range(3)} == {"garden"}


def test_source_copy_is_upright_and_without_metadata(tmp_path):
    root, source, state = _source(tmp_path)
    exif = Image.Exif()
    exif[274], exif[36867], exif[34853] = 6, "2012:09:03 10:00:00", {1: "N", 2: (50.0, 1.0, 2.0)}
    path = source / "trip" / "a.jpg"
    path.parent.mkdir()
    Image.new("RGB", (40, 30), "teal").save(path, "JPEG", exif=exif, comment=b"private")
    [short] = _pick(root, source, state, 1, "trip")["photos"]
    with Image.open(root / short) as im:
        assert im.size == (30, 40) and not dict(im.getexif()) and "comment" not in im.info
    entry = json.loads((root / "index.json").read_text(encoding="utf-8"))["photos"][0]
    assert entry["date"].startswith("2012-09-03") and (entry["width"], entry["height"]) == (30, 40)


def test_source_out_of_reach_keeps_the_list_and_the_last_series(tmp_path):
    root, source, state = _source(tmp_path)
    run("ramka_source.py", "index", source, state)
    last = _pick(root, source, state)
    listed, rotation = (state / ".ramka_photos.json").read_text(), (state / ".ramka_rotation.json").read_text()
    source.rename(tmp_path / "away")
    assert _pick(root, source, state) == last
    source.mkdir()  # what an unmounted share looks like
    assert _pick(root, source, state) == last
    known = json.loads(listed)
    known["listed"] = 0  # due for a new listing
    (state / ".ramka_photos.json").write_text(json.dumps(known))
    assert json.loads(run("ramka_source.py", "index", source, state).stdout)["photos"] == 5
    assert (state / ".ramka_rotation.json").read_text() == rotation


def test_source_without_photos_yet(tmp_path):
    root, source = tmp_path / "www" / "ramka", tmp_path / "none"
    empty = {"event": "", "folder": "", "photos": []}
    assert _pick(root, source, tmp_path) == empty
    assert json.loads(run("ramka_source.py", "index", source, tmp_path).stdout) == {"photos": 0, "pending": 0}
    assert json.loads(run("ramka_source.py", "albums", source, tmp_path).stdout) == {"albums": [], "counts": []}


def test_source_folder_that_cannot_be_read_keeps_its_photos(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(SHELL))
    import ramka_source
    root, source, state = _source(tmp_path)
    ramka_source.index(str(source), str(state))
    real = ramka_source.scan

    def broken(src, rel, found, failed, todo):
        if rel == "garden":
            failed.append(rel)
        else:
            real(src, rel, found, failed, todo)

    monkeypatch.setattr(ramka_source, "scan", broken)
    monkeypatch.setattr(ramka_source, "LIST_AGE", -1)
    assert "garden/b.JPG" in ramka_source.refresh_list(str(source), str(state))["photos"]
    monkeypatch.setattr(ramka_source, "scan", real)
    (source / "garden" / "b.JPG").unlink()  # read, and really gone
    assert "garden/b.JPG" not in ramka_source.refresh_list(str(source), str(state))["photos"]


def test_source_index_goes_on_where_it_stopped(tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(SHELL))
    import ramka_source
    root, source, state = _source(tmp_path)
    monkeypatch.setattr(ramka_source, "lock", lambda *a, **k: True)
    ramka_source.refresh_list(str(source), str(state))
    assert ramka_source.index(str(source), str(state), budget=-1) == {"photos": 5, "pending": 5}
    assert ramka_source.index(str(source), str(state)) == {"photos": 5, "pending": 0}
    monkeypatch.setattr(ramka_source, "details", lambda *a: pytest.fail("read again"))
    assert ramka_source.index(str(source), str(state)) == {"photos": 5, "pending": 0}


def test_source_damaged_photo_is_left_out(tmp_path):
    root, source, state = _source(tmp_path)
    (source / "garden" / "bad.jpg").write_bytes(b"no jpeg")
    for _ in range(3):  # before the index knows it, and after
        assert len(_pick(root, source, state, 5, "garden")["photos"]) == 1
    run("ramka_source.py", "index", source, state)
    assert len(_pick(root, source, state, 5, "garden")["photos"]) == 1


def _module(monkeypatch):
    monkeypatch.syspath_prepend(str(SHELL))
    import ramka_source
    monkeypatch.setattr(ramka_source, "_locks", [])
    return ramka_source


def test_source_that_does_not_answer_gives_the_last_series(tmp_path):
    """A read from a share that went away blocks; the pick still answers, with the series it has."""
    root, source, state = _source(tmp_path)
    last = _pick(root, source, state)
    code = ("import sys, time; sys.path.insert(0, sys.argv[1]); import ramka_source as r; r.PICK_DEADLINE = 1; "
            "r.reachable = lambda s: time.sleep(60); r.main(sys.argv[2:])")
    start = time.monotonic()
    result = subprocess.run([sys.executable, "-c", code, str(SHELL), "pick", root, source, state, "2"],
                            capture_output=True, text=True, timeout=30)
    assert json.loads(result.stdout) == last and "no answer" in result.stderr and time.monotonic() - start < 20


def test_source_second_pick_at_once_leaves_the_files_of_the_first(tmp_path, monkeypatch):
    root, source, state = _source(tmp_path)
    last = _pick(root, source, state)
    module = _module(monkeypatch)
    real = module.lock
    monkeypatch.setattr(module, "lock", lambda path, wait=0: real(path))
    before = _files(root)
    with open(state / ".ramka_rotation.json.lock", "w") as held:
        fcntl.flock(held, fcntl.LOCK_EX)
        assert module.pick(str(root), str(source), str(state), 2) == last
    assert _files(root) == before


def test_source_unreadable_photos_neither_block_the_others_nor_repeat(tmp_path, monkeypatch):
    root, source, state = _source(tmp_path)
    module = _module(monkeypatch)
    monkeypatch.setattr(module, "BATCH", 2)
    real = module.details
    monkeypatch.setattr(module, "details", lambda s, rel: None if rel.startswith("Wakacje") else real(s, rel))
    assert module.index(str(source), str(state)) == {"photos": 5, "pending": 4}
    module._locks.clear()  # the first run has ended
    assert module.index(str(source), str(state)) == {"photos": 5, "pending": 0}  # none could be read: later


def test_source_photo_out_of_reach_for_a_moment_is_not_damaged(tmp_path, monkeypatch):
    root, source, state = _source(tmp_path)
    module = _module(monkeypatch)
    exif = Image.Exif()
    exif[306] = "2010:07:01 12:00:00"
    Image.new("RGB", (30, 40)).save(source / "garden" / "b.JPG", exif=exif)
    real, failures = module.ramka_index.taken, [(None, None, None)]
    monkeypatch.setattr(module.ramka_index, "taken", lambda path: failures.pop() if failures else real(path))
    assert module.details(str(source), "garden/b.JPG")["date"].startswith("2010-07-01")  # not the file's own date
    monkeypatch.setattr(module.ramka_index, "taken", lambda path: (None, None, None))
    assert module.details(str(source), "garden/b.JPG")["w"] == 30  # it opens, its EXIF never reads
    assert module.details(str(source), "garden/gone.jpg") is None
    (source / "garden" / "bad.jpg").write_bytes(b"no jpeg")
    assert module.details(str(source), "garden/bad.jpg") == {"bad": True}


def test_source_slow_listing_goes_on_in_the_next_run(tmp_path, monkeypatch):
    root, source, state = _source(tmp_path)
    module = _module(monkeypatch)
    real, clock = module.scan, [0.0]

    def slow(*args):
        clock[0] += 30
        real(*args)

    monkeypatch.setattr(module, "scan", slow)
    monkeypatch.setattr(module.time, "monotonic", lambda: clock[0])
    monkeypatch.setattr(module, "lock", lambda *a, **k: True)
    answers = [module.index(str(source), str(state))]
    assert answers[0]["pending"] == 1 and (state / module.PART_NAME).exists()
    assert not (state / module.LIST_NAME).exists()
    while answers[-1]["pending"]:
        answers.append(module.index(str(source), str(state)))
        assert len(answers) < 6
    assert answers[-1]["photos"] == 5 and not (state / module.PART_NAME).exists()


def test_source_pick_before_the_list_is_complete_draws_from_what_is_found(tmp_path, monkeypatch):
    root, source, state = _source(tmp_path)
    part = {"source": str(source), "started": int(time.time()), "failed": [], "todo": ["Wakacje"],
            "found": {"garden/b.JPG": [1, 2]}}
    (state / "__pycache__").mkdir()
    (state / "__pycache__" / ".ramka_photos.part.json").write_text(json.dumps(part))
    assert _pick(root, source, state)["event"] == "garden"
    assert not (state / ".ramka_photos.json").exists()


def test_source_link_to_nothing_hides_only_itself(tmp_path):
    root, source, state = _source(tmp_path)
    (source / "garden" / "0.jpg").symlink_to(source / "gone.jpg")
    assert json.loads(run("ramka_source.py", "index", source, state).stdout) == {"photos": 5, "pending": 0}


def scene(path, seed, size=(640, 480), turn=0, quality=90):
    """A photo with a content of its own: coarse blocks of brightness, the same for the same seed."""
    import random
    draw = random.Random(seed)
    small = Image.new("L", (12, 9))
    small.putdata([draw.randrange(256) for _ in range(108)])
    path.parent.mkdir(parents=True, exist_ok=True)
    small.resize(size, Image.Resampling.BICUBIC).rotate(turn, expand=True).convert("RGB").save(path, "JPEG", quality=quality)


def test_source_pick_passes_over_copies_and_fills_the_series(tmp_path):
    """A photo saved again under another name, smaller, turned or in another folder is the same photo."""
    root, source, state = tmp_path / "config" / "www" / "ramka", tmp_path / "photos", tmp_path / "config"
    root.mkdir(parents=True)
    for n in range(3):
        scene(source / "party" / f"{n}.jpg", n)
    scene(source / "party" / "0_.jpg", 0, quality=40)
    scene(source / "party" / "1_.jpg", 1, size=(320, 240))
    scene(source / "party" / "2_.jpg", 2, turn=90)
    scene(source / "copies" / "x.jpg", 0, size=(1280, 960))
    scene(source / "garden" / "g.jpg", 7)
    picked = _pick(root, source, state, 20)
    assert len(picked["photos"]) == 4  # three of the party, one of the garden
    index = json.loads((root / "index.json").read_text(encoding="utf-8"))
    assert len(index["photos"]) == 4 and len(list((root / "@series" / "__pycache__").iterdir())) == 4
    assert len(_pick(root, source, state, 20)["photos"]) == 4  # there are no others: they come again


def test_source_plain_photos_are_not_taken_for_copies(tmp_path):
    root, source, state = _source(tmp_path)
    assert len(_pick(root, source, state, 20)["photos"]) == 5


def test_source_pick_goes_on_where_every_photo_has_a_copy(tmp_path):
    """The looks known must not cover every photo there is: the same series played for good."""
    root, source, state = tmp_path / "config" / "www" / "ramka", tmp_path / "photos", tmp_path / "config"
    root.mkdir(parents=True)
    for n in range(12):
        scene(source / "trip" / f"{n}.jpg", n)
        scene(source / "trip again" / f"{n}.jpg", n, size=(320, 240))
    series = [tuple(_pick(root, source, state, 4)["photos"]) for _ in range(12)]
    assert all(set(a) != set(b) for a, b in zip(series, series[1:]))
    assert all(len(s) == len(set(s)) for s in series) and sum(len(s) for s in series) >= 40


def test_pick_fills_a_series_from_many_folders_of_one_photo(tmp_path):
    root = tmp_path / "www" / "ramka"
    for n in range(60):
        (root / f"day {n}").mkdir(parents=True)
        (root / f"day {n}" / "a.jpg").write_bytes(b"x")
    assert len(json.loads(run("ramka_pick.py", root, 20).stdout)["photos"]) == 20


@pytest.mark.parametrize("kept", [{"photos": None}, {"photos": []}, {"photos": {"a": [["x"], "0.jpg"]}},
                                  {"photos": {}, "shown": 3, "recent": {}, "looks": ["no hex", 4, "1f"]}])
def test_fresh_state_reads_any_file(monkeypatch, kept):
    monkeypatch.syspath_prepend(str(SHELL))
    import ramka_pick
    state = ramka_pick.fresh_state(kept, {"a": ["0.jpg"]})
    assert ramka_pick.draw({"a": ["0.jpg"]}, state, 1)[1] == ["0.jpg"]
    assert state["looks"] in ([], ["1f"])


# A Home Assistant backup lists a folder and then opens each file; one that is gone by then can end it.
@pytest.fixture
def vanished(monkeypatch):
    """Every file the scripts take away, by removing or renaming it, while the test runs."""
    monkeypatch.syspath_prepend(str(SHELL))
    import ramka_pick
    gone = []
    for name in ("remove", "unlink", "replace", "rename"):
        real = getattr(ramka_pick.os, name)

        def spy(path, *args, _real=real):
            _real(path, *args)
            gone.append(Path(path))

        monkeypatch.setattr(ramka_pick.os, name, spy)
    return gone


def _packed(paths):
    """Those a backup packs: both Supervisor and Core leave out `**/__pycache__/*`, and nothing else that fits."""
    return [p for p in paths if p.parent.name != "__pycache__"]


def test_source_takes_away_no_file_a_backup_packs(tmp_path, monkeypatch, vanished):
    root, source, state = _source(tmp_path)
    module = _module(monkeypatch)
    monkeypatch.setattr(module, "lock", lambda *a, **k: True)
    assert module.index(str(source), str(state), budget=-1)["pending"] == 1  # leaves an unfinished listing
    assert module.index(str(source), str(state))["pending"] == 0
    for _ in range(6):
        assert module.pick(str(root), str(source), str(state), 2)["photos"]
    names = {p.name for p in vanished}
    assert ".ramka_photos.part.json" in names and "index.json.tmp" in names and ".ramka_photos.json.tmp" in names
    assert any(n.endswith(".jpg") for n in names) and any(n.endswith(".jpg.tmp") for n in names)
    assert _packed(vanished) == []


def test_pick_takes_away_no_file_a_backup_packs(tmp_path, vanished):
    import ramka_index
    import ramka_pick
    root = tmp_path / "www" / "ramka"
    deep = _long(root)
    ramka_pick.main(str(root), 5)
    (deep / "a.jpg").unlink()
    vanished.remove(deep / "a.jpg")  # the owner's doing
    ramka_index.main(str(root))
    names = {p.name for p in vanished}
    assert ".ramka_rotation.json.tmp" in names and "index.json.tmp" in names
    assert any(n.endswith(".jpg") for n in names) and any(n.endswith(".jpg.tmp") for n in names)
    assert _packed(vanished) == []


def test_index_does_not_make_a_missing_photo_folder(tmp_path):
    """A mistyped photo_dir is an error, not a new empty folder."""
    result = subprocess.run([sys.executable, str(SHELL / "ramka_index.py"), str(tmp_path / "typo")], capture_output=True)
    assert result.returncode != 0 and not (tmp_path / "typo").exists()


def test_copies_of_an_earlier_version_go(tmp_path):
    """Up to 0.85.0 they lay in @series/ and @ramka-long/ themselves, where a backup packs them."""
    root, source, state = _source(tmp_path)
    old = root / "@series" / "old.jpg"
    photo(old)
    (root / "index.json").write_text(json.dumps({"series": 1, "photos": [
        {"path": "@series/old.jpg", "event": "garden", "folder": "garden"}]}))
    source.rename(tmp_path / "away")
    assert _pick(root, source, state)["photos"] == ["@series/old.jpg"]  # still the last series
    (tmp_path / "away").rename(source)
    _pick(root, source, state)
    assert old.exists()  # a screen may still show it
    _pick(root, source, state)
    assert not old.exists()

    own = tmp_path / "own"
    _long(own)
    photo(own / "@ramka-long" / "0123456789abcdef.jpg")
    run("ramka_index.py", own)
    assert not (own / "@ramka-long" / "0123456789abcdef.jpg").exists()
    [stand_in] = [p["path"] for p in json.loads((own / "index.json").read_text())["photos"] if p["path"].startswith("@")]
    assert (own / stand_in).is_file()


def test_an_unfinished_listing_of_an_earlier_version_goes(tmp_path):
    root, source, state = _source(tmp_path)
    old = state / ".ramka_photos.part.json"
    old.write_text("{}")
    run("ramka_source.py", "index", source, state)
    assert not old.exists()
