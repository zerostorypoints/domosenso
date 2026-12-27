#!/usr/bin/env python3
"""Pick the Ramka's next photo series from the photo tree. A large folder comes more often than a
small one, but far less than its photos would give it: a hundred times the photos, ten times the series.

The photo tree is every folder below the root that holds JPEGs at some depth; hidden folders and
@-folders such as a NAS's @eaDir are skipped, and photos directly in the root are not shown. A
folder that holds photos itself is an event. Each draw:

1. takes an event at random, weighted by its turns left in the running cycle, never the event shown
   last when another has turns left. An event has as many turns as the square root of its photos;
2. shows up to N of that event's photos not yet shown, in random order (fewer when fewer are left),
   and starts over with them once each has been shown;
3. starts a new cycle once every event of the chosen folders has had its turns.

So no photo comes twice before every photo of its event has come once. The photos have no common
cycle: showing each of them once before any again would give a large folder its full share back.

The cycle lives in <root>/../.ramka_rotation.json, outside the photo tree. Folders and photos added
since join the running cycle, removed ones drop out. With albums chosen on the settings dashboard's
Photos page (folder paths, "2025" or "2025/Lisbon"), only folders inside them are drawn from; a
chosen path that is gone is skipped, and with none left every folder is, each said on stderr.
Prints JSON for the ambient loop's response_variable:

    {"event": "Day 1", "folder": "2025/Lisbon/Day 1", "photos": ["2025/Lisbon/Day 1/a.jpg", ...]}

Called by the ramka package's shell_command.<prefix>_pick with the photo_dir input (installed as
/config/shell/ramka_pick.py):

    python3 /config/shell/ramka_pick.py [/config/www/ramka] [5] [<album path> ...]

and with --albums, every folder that holds photos at some depth, the albums to choose from (the
index automation's shell_command.<prefix>_albums):

    python3 /config/shell/ramka_pick.py /config/www/ramka --albums  ->  {"albums": ["2025", "2025/Lisbon", ...]}
"""
import hashlib
import json
import math
import shutil
import os
import random
import sys

STATE_NAME = ".ramka_rotation.json"
MAX_PATH = 255  # input_text.<prefix>_photo holds "<folder path>/<file>"
LONG_DIR = "@ramka-long"  # stand-ins for longer paths; "@" keeps it out of the draw and the index walk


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
        tmp = dst + ".tmp"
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
    """The folders to choose from: every one that holds photos at some depth, as '/' paths, sorted."""
    return sorted(n.replace(os.sep, "/") for n in nodes(folders))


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
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(tmp, path)
    except OSError as e:  # the series still plays; the next draw only forgets this one
        print(f"rotation not saved: {e}", file=sys.stderr)


def turns(photos):
    """The series an event gets in one cycle: the square root of its photos, at least one."""
    return max(1, round(math.sqrt(len(photos))))


def pick_event(folders, state):
    """An event drawn with a weight of its turns left in the running cycle, noted in `state` (its turn
    and `last_event`); once every event has had its turns, a new cycle starts over these folders."""
    used, last = state["turns"], state["last_event"]
    left = {f: max(0, turns(ps) - used.get(f, 0)) for f, ps in folders.items()}
    if not any(left.values()):
        for f in folders:
            used.pop(f, None)
        left = {f: turns(ps) for f, ps in folders.items()}
    weighted = {f: n for f, n in left.items() if n and f != last} or {f: n for f, n in left.items() if n}
    names = sorted(weighted)
    folder = random.choices(names, weights=[weighted[f] for f in names])[0]
    used[folder] = used.get(folder, 0) + 1
    state["last_event"] = folder
    return folder


def series(photos, cycle, count):
    """Up to `count` different photos of an event not yet shown in its cycle, added to it; once every
    one has been shown, its cycle starts over."""
    shown = set(cycle)
    left = [p for p in photos if p not in shown]
    if not left:
        cycle.clear()
        left = list(photos)
    random.shuffle(left)
    picked = left[:count]
    cycle.extend(picked)
    return picked


def fresh_state(state, all_folders):
    """The photos shown and the turns taken in the running cycles, kept for the folders and photos that
    still exist (from a file of any earlier picker), and the event shown last."""
    last = state.get("last_event")
    if not isinstance(last, str):
        old = state.get("last") or last
        last = ""
        if isinstance(old, dict):  # an earlier picker, a folder per level: the deepest one it walked into
            last = max((t for t in old.values() if isinstance(t, str) and t in all_folders), key=len, default="")
    used = state.get("turns")
    there = {f: set(ps) for f, ps in all_folders.items()}
    return {
        "photos": {f: [p for p in c if p in there[f]]
                   for f, c in state.get("photos", {}).items() if f in all_folders and isinstance(c, list)},
        "turns": {f: n for f, n in (used if isinstance(used, dict) else {}).items()
                  if f in all_folders and isinstance(n, int)},
        "last_event": last if last in all_folders else "",
    }


def choose(folders, chosen):
    """The folders inside the chosen albums; every folder when none is chosen or none is left."""
    chosen = [os.path.normpath(a.replace("/", os.sep)) for a in chosen if a]
    known = nodes(folders)
    valid = [a for a in chosen if a in known]
    for a in chosen:
        if a not in valid:
            print(f"album {a.replace(os.sep, '/')} not found" + ("" if valid else ", using all"), file=sys.stderr)
    return {f: p for f, p in folders.items() if in_branch(f, valid)} if valid else folders


def main(root, count, chosen=()):
    all_folders = leaf_folders(root)
    folders = choose(all_folders, chosen)
    if not folders:
        print(json.dumps({"event": "", "folder": "", "photos": []}))
        return
    parent = os.path.dirname(os.path.abspath(root))
    state_path = os.path.join(parent, STATE_NAME)
    state = fresh_state(load_state(state_path), all_folders)

    folder = pick_event(folders, state)
    names = series(folders[folder], state["photos"].setdefault(folder, []), max(count, 0))
    save_state(state_path, state)
    try:  # the picker before rotation cycles (ramka 0.21 and older) remembered only the last folder
        os.remove(os.path.join(parent, ".ramka_last_pick"))
    except OSError:
        pass

    rel = folder.replace(os.sep, "/")
    picked = [shown_path(root, f"{rel}/{p}") for p in names]
    refresh_index_if_stale(root, picked)
    print(json.dumps({"event": os.path.basename(folder), "folder": rel, "photos": picked}, ensure_ascii=False))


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
        print(json.dumps({"albums": albums(leaf_folders(root))}, ensure_ascii=False))
    else:
        main(root, int(sys.argv[2]) if len(sys.argv) > 2 else 5, sys.argv[3:])
