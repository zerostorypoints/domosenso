#!/usr/bin/env python3
"""Pick the Ramka's next photo series from the photo tree. No photo comes twice in a cycle, and a
large folder does not crowd out the small ones.

The photo tree is every folder below the root that holds JPEGs at some depth; hidden folders and
@-folders such as a NAS's @eaDir are skipped, and photos directly in the root are not shown. A
folder that holds photos itself is an event. In a cycle an event of up to 100 photos shows each of
them once, a larger one ten times the square root of its photos (350 of 1200). Each draw:

1. takes an event at random, weighted by the photos it still has to show in the running cycle; the
   events shown last rest while others have photos left;
2. shows up to N of those photos, in random order. When the event has fewer, the next event drawn
   fills the series up;
3. starts a new cycle once every event of the chosen folders has shown its photos. A large event
   goes on with the photos it has not shown yet.

The cycle lives in <root>/../.ramka_rotation.json, outside the photo tree. Folders and photos added
since join the running cycle, removed ones drop out. With albums chosen on the settings dashboard's
Photos page (folder paths, "2025" or "2025/Lisbon"), only folders inside them are drawn from; a
chosen path that is gone is skipped, and with none left every folder is, each said on stderr.
Prints JSON for the ambient loop's response_variable:

    {"event": "Day 1", "folder": "2025/Lisbon/Day 1", "photos": ["2025/Lisbon/Day 1/a.jpg", ...]}

`event` and `folder` are those of the first photo.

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
WHOLE = 10  # an event of up to WHOLE * WHOLE photos shows them all in one cycle
REST = 5  # the events shown last, which rest while others have photos left
DRAWS = 12  # events drawn at most to fill one series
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


def quota(photos):
    """The photos an event shows in one cycle: all of a small one, a part of a large one."""
    return min(len(photos), math.ceil(WHOLE * math.sqrt(len(photos))))


def draw(folders, state, count, new_cycle=True):
    """The next event and up to `count` of its photos not yet shown, noted in `state`. When every event
    has shown its photos a new cycle starts, or with new_cycle=False the answer is (None, [])."""
    taken, recent = state["taken"], state["recent"]
    left = {f: quota(ps) - taken.get(f, 0) for f, ps in folders.items()}
    if not any(n > 0 for n in left.values()):
        if not new_cycle:
            return None, []
        for f in folders:
            taken.pop(f, None)
        state["looks"].clear()
        left = {f: quota(ps) for f, ps in folders.items()}
    left = {f: n for f, n in left.items() if n > 0}
    weighted = {}
    for rest in (min(REST, len(folders) // 2), 1, 0):
        resting = recent[-rest:] if rest else []
        weighted = weighted or {f: n for f, n in left.items() if f not in resting}
    names = sorted(weighted)
    folder = random.choices(names, weights=[weighted[f] for f in names])[0]
    picked = series(folders[folder], state["photos"].setdefault(folder, []), min(count, left[folder]), taken.get(folder, 0))
    taken[folder] = taken.get(folder, 0) + len(picked)
    recent.append(folder)
    del recent[:-REST]
    return folder, picked


def series(photos, cycle, count, taken=0):
    """Up to `count` different photos of an event not yet shown, added to `cycle`; once every one has
    been shown, it starts over with all but the `taken` last ones, which the running cycle has shown."""
    shown = set(cycle)
    left = [p for p in photos if p not in shown]
    if not left:
        del cycle[:len(cycle) - taken]
        left = [p for p in photos if p not in set(cycle)]
    random.shuffle(left)
    picked = left[:count]
    cycle.extend(picked)
    return picked


def fresh_state(state, all_folders):
    """The draw's memory, kept for the folders and photos that still exist, from a file of any earlier picker:
    `photos` (folder: photos shown), `taken` (folder: how many of them in the running cycle), `recent` (the
    events shown last, the newest at the end) and `looks` (what the photos shown look like, ramka_source.py)."""
    recent = state.get("recent")
    if not isinstance(recent, list):
        last = state.get("last_event") or state.get("last")
        if isinstance(last, dict):  # a picker that went level by level: the deepest folder it walked into
            last = max((t for t in last.values() if isinstance(t, str) and t in all_folders), key=len, default="")
        recent = [last]
    there = {f: set(ps) for f, ps in all_folders.items()}
    photos = {f: [p for p in c if p in there[f]]
              for f, c in state.get("photos", {}).items() if f in all_folders and isinstance(c, list)}
    taken = state.get("taken")
    if not isinstance(taken, dict):  # what an earlier picker showed belongs to the running cycle
        taken = {f: min(len(c), quota(all_folders[f])) for f, c in photos.items()}
    looks = state.get("looks")
    return {
        "photos": photos,
        "taken": {f: n for f, n in taken.items() if f in all_folders and isinstance(n, int)},
        "recent": [f for f in recent if isinstance(f, str) and f in all_folders],
        "looks": looks if isinstance(looks, list) else [],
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

    rels = []
    for _ in range(DRAWS):
        folder, names = draw(folders, state, max(count, 0) - len(rels), new_cycle=not rels)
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
        print(json.dumps({"albums": albums(leaf_folders(root))}, ensure_ascii=False))
    else:
        main(root, int(sys.argv[2]) if len(sys.argv) > 2 else 5, sys.argv[3:])
