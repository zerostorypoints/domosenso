#!/usr/bin/env python3
"""Pick the Ramka's next photo series from the photo tree. A photo shown does not come again for a set
number of photos, and a large folder does not crowd out the small ones.

The photo tree is every folder below the root that holds JPEGs at some depth; hidden folders and
@-folders such as a NAS's @eaDir are skipped, and photos directly in the root are not shown. A
folder that holds photos itself is an event. Each draw:

1. leaves out the photos among the last `--again-after` ones shown (at most half of all, so that there
   is always something to draw from);
2. takes an event at random, weighted by the square root of its photos; the events shown last rest
   while others have photos;
3. shows up to N of its photos, in random order, first those it has not shown since it last went
   through all of them. When it has fewer than N, the next event drawn fills the series up.

The memory of what was shown lives in <root>/../.ramka_rotation.json, outside the photo tree. Folders and photos added
since are drawn from at once, removed ones drop out. With albums chosen on the settings dashboard's
Photos page (folder paths, "2025" or "2025/Lisbon"), only folders inside them are drawn from; a
chosen path that is gone is skipped, and with none left every folder is, each said on stderr.
Prints JSON for the ambient loop's response_variable:

    {"event": "Day 1", "folder": "2025/Lisbon/Day 1", "photos": ["2025/Lisbon/Day 1/a.jpg", ...]}

`event` and `folder` are those of the first photo.

Called by the ramka package's shell_command.<prefix>_pick with the photo_dir input (installed as
/config/shell/ramka_pick.py):

    python3 /config/shell/ramka_pick.py [/config/www/ramka] [5] [--again-after=1000] [<album path> ...]

and with --albums, every folder that holds photos at some depth, the albums to choose from (the
index automation's shell_command.<prefix>_albums):

    python3 /config/shell/ramka_pick.py /config/www/ramka --albums  ->  {"albums": ["2025", "2025/Lisbon", ...], "counts": [0, 41, ...]}
"""
import hashlib
import json
import math
import shutil
import os
import random
import sys

STATE_NAME = ".ramka_rotation.json"
OWN = "/."  # behind a folder's path: its own photos, without the folders inside it
MAX_PATH = 255  # input_text.<prefix>_photo holds "<folder path>/<file>"
AGAIN_AFTER = 1000  # photos before one comes again, when the caller does not say
MEMORY = 5000  # photos shown that are remembered: the most --again-after can ask for
REST = 5  # the events shown last, which rest while others have photos left
DRAWS = 12  # events drawn at most to fill one series, besides one for each of its photos
# A Home Assistant backup lists a folder, then opens each file, and can fail as a whole when one is gone by then. Of the
# names it leaves out at any depth only this one takes files of ours (`**/__pycache__/*`, Supervisor and Core): what a
# script will remove or rename lies in such a folder, on the same file system as its target.
UNPACKED = "__pycache__"
OLD_LONG_DIR = "@ramka-long"  # up to 0.85.0 the stand-ins lay here themselves
LONG_DIR = f"{OLD_LONG_DIR}/{UNPACKED}"  # stand-ins for longer paths; "@" keeps it out of the draw and the index walk


def temporary(path):
    """Where to write what then replaces `path`; its folder is made."""
    folder, name = os.path.split(path)
    if os.path.basename(folder) != UNPACKED:
        folder = os.path.join(folder, UNPACKED)
    try:
        os.mkdir(folder)  # not makedirs: a photo_dir that is not there stays an error
    except FileExistsError:
        pass
    return os.path.join(folder, name + ".tmp")


def stand_in(rel):
    """The short path that stands in for a photo path too long for the photo helper (SPEC-057 amendment 1)."""
    return f"{LONG_DIR}/{hashlib.sha1(rel.encode('utf-8')).hexdigest()[:16]}.jpg"


def shown_path(root, rel):
    """The path the loop shows a photo under: its own, or a stand-in (a hard link, else a copy) when
    "<folders>/<file>" is longer than the photo helper holds."""
    if len(rel) <= MAX_PATH:
        return rel
    short = stand_in(rel)
    src, dst = os.path.join(root, rel), os.path.join(root, short)
    try:
        if os.path.exists(dst) and (os.path.samefile(src, dst) or (
                os.path.getsize(dst) == os.path.getsize(src) and os.path.getmtime(dst) >= os.path.getmtime(src))):
            return short
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        tmp = temporary(dst)
        if os.path.exists(tmp):
            os.remove(tmp)
        try:
            os.link(src, tmp)
        except OSError:  # no hard links here: a copy
            shutil.copy2(src, tmp)
        os.replace(tmp, dst)
    except OSError as e:  # the series still plays; this photo may not show
        print(f"stand-in for a long path not made: {e}", file=sys.stderr)
    return short


def leaf_folders(root):
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if not d.startswith("@") and not d.startswith(".")]
        photos = sorted(f for f in filenames if f.lower().endswith((".jpg", ".jpeg")) and not f.startswith("."))
        if photos and dirpath != root:
            out[os.path.relpath(dirpath, root)] = photos
    return out


def nodes(folders):
    """Every folder that holds photos at some depth: the folders with photos and their parents."""
    out = set()
    for folder in folders:
        parts = folder.split(os.sep)
        out.update(os.sep.join(parts[:i]) for i in range(1, len(parts) + 1))
    return out


def albums(folders):
    """The folders to choose from: every one that holds photos at some depth, as '/' paths, sorted; and
    beside them how many photos lie in each folder itself (0: only in the folders inside it)."""
    names = sorted(nodes(folders), key=lambda n: n.replace(os.sep, "/"))
    return {"albums": [n.replace(os.sep, "/") for n in names], "counts": [len(folders.get(n, ())) for n in names]}


def in_branch(folder, chosen):
    return any(folder == c or folder.startswith(c + os.sep) for c in chosen)


def load_state(path):
    try:
        with open(path, encoding="utf-8") as f:
            state = json.load(f)
    except (OSError, ValueError):
        return {}
    return state if isinstance(state, dict) else {}


def save_state(path, state):
    try:
        tmp = temporary(path)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
    except OSError as e:  # the series still plays; the next draw only forgets this one
        print(f"rotation not saved: {e}", file=sys.stderr)


def window(folders, again, so_far=0):
    """How many of the photos shown last do not come again: `again`, at most half of the photos there
    are, and at least the `so_far` ones of the running series."""
    return max(min(again, MEMORY, sum(len(ps) for ps in folders.values()) // 2), so_far)


def draw(folders, state, count, again=AGAIN_AFTER, so_far=0):
    """The next event and up to `count` of its photos, noted in `state`; (None, []) when the `so_far` photos of
    the running series leave none."""
    shown, recent = state["shown"], state["recent"]
    last = window(folders, again, so_far)
    resting = set(shown[-last:]) if last else set()
    free = {f: [p for p in ps if f"{f}/{p}" not in resting] for f, ps in folders.items()}
    free = {f: ps for f, ps in free.items() if ps}
    if not free:
        return None, []
    names = []
    for rest in (min(REST, len(folders) // 2), 1, 0):
        names = names or sorted(f for f in free if f not in (recent[-rest:] if rest else []))
    folder = random.choices(names, weights=[math.sqrt(len(folders[f])) for f in names])[0]
    picked = series(free[folder], state["photos"].setdefault(folder, []), count)
    shown.extend(f"{folder}/{p}" for p in picked)
    del shown[:-MEMORY]
    recent.append(folder)
    del recent[:-REST]
    return folder, picked


def series(free, went, count):
    """Up to `count` of an event's free photos in random order, those not among `went`, the ones it has shown
    since it last went through all; once none is left it starts over."""
    left = [p for p in free if p not in set(went)]
    if not left:
        went.clear()
        left = list(free)
    random.shuffle(left)
    picked = left[:count]
    went.extend(picked)
    return picked


def fresh_state(state, all_folders):
    """The draw's memory, kept for the folders and photos that still exist, from a file of any earlier picker:
    `photos` (folder: photos shown since it last went through all), `shown` (the photos shown last, the newest
    at the end), `recent` (so the events) and `looks` (what those photos look like, ramka_source.py)."""
    recent = state.get("recent")
    if not isinstance(recent, list):
        last = state.get("last_event") or state.get("last")
        if isinstance(last, dict):  # a picker that went level by level: the deepest folder it walked into
            last = max((t for t in last.values() if isinstance(t, str) and t in all_folders), key=len, default="")
        recent = [last]
    there = {f: set(ps) for f, ps in all_folders.items()}
    photos = state.get("photos")
    photos = {f: [p for p in c if isinstance(p, str) and p in there[f]]
              for f, c in (photos if isinstance(photos, dict) else {}).items() if f in all_folders and isinstance(c, list)}
    shown = state.get("shown")
    if not isinstance(shown, list):  # an earlier picker kept no order: all it showed counts as shown lately
        shown = [f"{f}/{p}" for f, c in photos.items() for p in c]
    looks = state.get("looks")
    return {
        "photos": photos,
        "shown": [s for s in shown if isinstance(s, str)][-MEMORY:],
        "recent": [f for f in recent if isinstance(f, str) and f in all_folders],
        "looks": [x for x in looks if isinstance(x, str) and set(x) <= set("0123456789abcdef")][-MEMORY:] if isinstance(looks, list) else [],
    }


def options(args):
    """The arguments behind the count: (--again-after, the album paths)."""
    given = [a for a in args if a.startswith("--again-after=")]
    try:
        again = max(0, int(given[-1].split("=")[1])) if given else AGAIN_AFTER
    except ValueError:
        again = AGAIN_AFTER
    return again, [a for a in args if a not in given]


def choose(folders, chosen):
    """The folders inside the chosen albums (`<folder>/.`: that folder without the ones inside it);
    every folder when none is chosen or none is left."""
    known = nodes(folders)
    branches, own, gone = [], set(), []
    for a in filter(None, chosen):
        path = os.path.normpath(a.replace("/", os.sep))
        if a.endswith(OWN) and path in folders:
            own.add(path)
        elif not a.endswith(OWN) and path in known:
            branches.append(path)
        else:
            gone.append(a)
    for a in gone:
        print(f"album {a} not found" + ("" if branches or own else ", using all"), file=sys.stderr)
    if not branches and not own:
        return folders
    return {f: p for f, p in folders.items() if f in own or in_branch(f, branches)}


def main(root, count, chosen=(), again=AGAIN_AFTER):
    all_folders = leaf_folders(root)
    folders = choose(all_folders, chosen)
    if not folders:
        print(json.dumps({"event": "", "folder": "", "photos": []}))
        return
    parent = os.path.dirname(os.path.abspath(root))
    state_path = os.path.join(parent, STATE_NAME)
    state = fresh_state(load_state(state_path), all_folders)

    rels = []
    for _ in range(DRAWS + max(count, 0)):
        folder, names = draw(folders, state, max(count, 0) - len(rels), again, len(rels))
        rels += [f"{folder.replace(os.sep, '/')}/{n}" for n in names]
        if not names or len(rels) >= count:
            break
    save_state(state_path, state)
    try:  # the picker before rotation cycles (ramka 0.21 and older) remembered only the last folder
        os.remove(os.path.join(parent, ".ramka_last_pick"))
    except OSError:
        pass

    rel = rels[0].rsplit("/", 1)[0] if rels else ""
    picked = [shown_path(root, p) for p in rels]
    refresh_index_if_stale(root, picked)
    print(json.dumps({"event": rel.rsplit("/", 1)[-1], "folder": rel, "photos": picked}, ensure_ascii=False))


def refresh_index_if_stale(root, picked):
    """A photo that index.json does not know (a folder added since the last rebuild) would show
    without its caption; rebuild the index right away in that case."""
    index_path = os.path.join(root, "index.json")
    try:
        with open(index_path, encoding="utf-8") as f:
            known = {p["path"] for p in json.load(f).get("photos", [])}
    except (OSError, ValueError):
        known = set()
    if all(p in known for p in picked):
        return
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    try:
        import ramka_index
        ramka_index.main(root)
    except Exception as e:  # the series still plays, only the caption may be missing
        print(f"index refresh failed: {e}", file=sys.stderr)


if __name__ == "__main__":
    root = sys.argv[1] if len(sys.argv) > 1 else "/config/www/ramka"
    if sys.argv[2:3] == ["--albums"]:
        print(json.dumps(albums(leaf_folders(root)), ensure_ascii=False))
    else:
        again_after, chosen_albums = options(sys.argv[3:])
        main(root, int(sys.argv[2]) if len(sys.argv) > 2 else 5, chosen_albums, again_after)
