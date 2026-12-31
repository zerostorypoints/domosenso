#!/usr/bin/env python3
"""The Ramka's photos from a folder outside /config/www, such as a NAS share mounted at /media/photos
(input photo_source, SPEC-109). The photos stay there and nothing is ever written there.

    ramka_source.py index  <source> <state dir>                         -> {"photos": n, "pending": m}
    ramka_source.py albums <source> <state dir>                         -> {"albums": [...]}
    ramka_source.py pick <photo_dir> <source> <state dir> <count> [<album path> ...]
                                                    -> {"event": ..., "folder": ..., "photos": [...]}

`index` lists the photos into <state dir>/.ramka_photos.json and reads the date and camera of the new
and changed ones, for at most BUDGET seconds, since Home Assistant ends a shell command after 60;
"pending" says how many are left for the next run, 0 when a run could read none of them. A listing that
takes longer goes on in the next run too. The list and the rotation name the family's folders, so both lie
outside www, which Home Assistant serves without a login.

`pick` draws as ramka_pick.py does and writes the series as screen-sized JPEGs without EXIF (no place)
into <photo_dir>/@series/__pycache__, a folder no backup packs (ramka_pick.UNPACKED), with
<photo_dir>/index.json for the captions of these photos only. The series before stays too, as a screen may
still show it; older copies go. With the source out of reach the last series is returned again, also when
the NAS does not answer at all: a read from a share that went away can block for minutes, so the work runs
in a thread that is left behind at its deadline.
"""
import fcntl
import hashlib
import json
import os
import random
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from PIL import Image, ImageOps, UnidentifiedImageError

import ramka_index
import ramka_pick

LIST_NAME = ".ramka_photos.json"
OLD_PART_NAME, OLD_SERIES_DIR = ".ramka_photos.part.json", "@series"  # up to 0.85.0, where a backup packs them
PART_NAME = f"{ramka_pick.UNPACKED}/{OLD_PART_NAME}"  # a listing that did not fit into one run
SERIES_DIR = f"{OLD_SERIES_DIR}/{ramka_pick.UNPACKED}"
BUDGET = 40  # seconds of reading per index run
INDEX_DEADLINE, PICK_DEADLINE = 52, 25  # seconds until a run gives up on a NAS that does not answer
SAVE_EVERY = 10  # seconds between two saves of the list while reading, so a run cut short keeps its work
BATCH = 40
FIRST_LOOK = 8  # seconds a pick looks for photos itself while there is no list yet
PART_AGE = 3600  # seconds an unfinished listing is gone on with
LIST_AGE = 600  # seconds a listing holds; the runs that go on reading dates do not list again
READERS = 4
MAX_EDGE = 1920
FILL = 12  # seconds after which a series is no longer filled up from further events
PLAIN = 10  # of 256: a photo with less between its darkest and brightest spot is not compared
SAME = 24  # of 256: two copies of a photo differ in up to 13 points, two different photos in 48 and more
SKIP_SUFFIX = ".files"  # "<photo>.jpg.files": the thumbnails an old album program left beside each photo


class Unreachable(Exception):
    """The source cannot be read now: not mounted, switched off, or empty."""


def lock(path, wait=0.0):
    """An exclusive lock on a file for the life of this process; False when another run still holds it."""
    handle = open(path, "w")
    until = time.monotonic() + wait
    while True:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            _locks.append(handle)
            return True
        except OSError:
            if time.monotonic() >= until:
                handle.close()
                return False
            time.sleep(0.2)


_locks = []


def write_json(path, data):
    # One name: each file has one writer at a time, and a run cut short leaves one at most.
    tmp = ramka_pick.temporary(path)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def scan(source, rel, found, failed, todo):
    """List one folder: its JPEGs into `found`, its folders into `todo`; into `failed` when it cannot be read whole."""
    try:
        with os.scandir(os.path.join(source, rel)) as entries:
            for e in entries:
                if e.name.startswith((".", "@", "#")) or not e.name.isprintable():
                    continue  # isprintable: a name that is not UTF-8 cannot be written into the list
                path = f"{rel}/{e.name}" if rel else e.name
                try:
                    if e.is_dir():
                        if not e.name.lower().endswith(SKIP_SUFFIX):
                            todo.append(path)
                    elif rel and e.name.lower().endswith((".jpg", ".jpeg")):
                        st = e.stat()
                        found[path] = (st.st_size, int(st.st_mtime))
                except FileNotFoundError:  # deleted this moment, or a link to nothing: only this entry is left out
                    continue
                except OSError:
                    if rel not in failed:
                        failed.append(rel)
    except OSError as e:
        failed.append(rel)
        print(f"folder not read: {rel or source}: {e.strerror}", file=sys.stderr)


def walk(source, seconds, part=None, save=None):
    """The source's JPEGs below its top folder, listed for at most `seconds`: {"found": {path: (size, mtime)},
    "failed": [folders that could not be read], "todo": [folders left]}. It goes on from `part`, an earlier
    unfinished one, and calls save(part) from time to time, so a slow NAS is listed over several runs."""
    part = part or {"found": {}, "failed": [], "todo": [""]}
    start = saved = time.monotonic()
    while part["todo"] and time.monotonic() - start < seconds:
        scan(source, part["todo"].pop(), part["found"], part["failed"], part["todo"])
        if save and time.monotonic() - saved > SAVE_EVERY:
            save(part)
            saved = time.monotonic()
    return part


def load_list(source, state_dir):
    known = ramka_pick.load_state(os.path.join(state_dir, LIST_NAME))
    return known if known.get("source") == source and known.get("photos") else {}


def load_part(source, state_dir):
    """The unfinished listing of an earlier run, unless it is old."""
    part = ramka_pick.load_state(os.path.join(state_dir, PART_NAME))
    return part if part.get("source") == source and 0 <= time.time() - part.get("started", 0) < PART_AGE else None


def refresh_list(source, state_dir, seconds=BUDGET):
    """The photo list, listed again when older than LIST_AGE; None when the listing needs another run. What is
    known of an unchanged photo stays, and so do the photos of a folder that could not be read this time.
    Only an index run calls this, under its lock."""
    known = load_list(source, state_dir)
    photos = known.get("photos", {})
    if photos and 0 <= time.time() - known.get("listed", 0) < LIST_AGE:
        return known
    part_path = os.path.join(state_dir, PART_NAME)
    part = load_part(source, state_dir) or {"source": source, "started": int(time.time()),
                                            "found": {}, "failed": [], "todo": [""]}
    walk(source, seconds, part, lambda p: write_json(part_path, p))
    if part["todo"]:
        write_json(part_path, part)
        return None
    for path in (part_path, os.path.join(state_dir, OLD_PART_NAME)):
        if os.path.exists(path):
            os.remove(path)
    found, failed = part["found"], part["failed"]
    if not found:  # an unmounted share is a missing or an empty folder: never a reason to forget the photos
        if photos:
            print("source out of reach, the list stays", file=sys.stderr)
            return known
        raise Unreachable(source)
    new = {}
    for rel, (size, mtime) in found.items():
        old = photos.get(rel)
        new[rel] = old if old and (old["size"], old["mtime"]) == (size, mtime) else {"size": size, "mtime": mtime}
    for rel, old in photos.items():
        if rel not in new and any(not f or rel.startswith(f + "/") for f in failed):
            new[rel] = old
    known = {"source": source, "listed": int(time.time()), "photos": new}
    write_json(os.path.join(state_dir, LIST_NAME), known)
    return known


def photos_now(source, state_dir):
    """The photos to draw from: the list, or before the first one is complete what is found so far."""
    known = load_list(source, state_dir)
    if known:
        return known["photos"]
    found = (load_part(source, state_dir) or {}).get("found") or walk(source, FIRST_LOOK)["found"]
    return {rel: {"size": size, "mtime": mtime} for rel, (size, mtime) in found.items()}


def details(source, rel):
    """What the caption needs of one photo; {"bad": True} for a damaged one, None when it cannot be read now."""
    path = os.path.join(source, rel)
    try:
        when, size, info = ramka_index.taken(path)
        if when is None:  # taken() does not say why: damaged for good, or only out of reach at that moment
            with Image.open(path) as im:
                size = im.size
            when, again, info = ramka_index.taken(path)
            size = again or size
        if when is None:  # it opens, but its EXIF does not read
            when, info = datetime.fromtimestamp(os.path.getmtime(path)).isoformat(), {}
    except UnidentifiedImageError:
        return {"bad": True}
    except OSError:
        return None
    except Exception:  # Pillow's other kinds: a damaged header, a picture too large to open
        return {"bad": True}
    return {"date": when, "w": size[0], "h": size[1], **info}


def pending(photos):
    return [rel for rel, p in photos.items() if "date" not in p and not p.get("bad")]


def index(source, state_dir, budget=BUDGET):
    start = saved = time.monotonic()
    if not lock(os.path.join(state_dir, LIST_NAME + ".lock")):
        print("another index run is at work", file=sys.stderr)
        return {"photos": 0, "pending": 0}
    path = os.path.join(state_dir, LIST_NAME)
    known = refresh_list(source, state_dir, budget)
    if known is None:
        return {"photos": 0, "pending": 1}  # the listing goes on in the next run
    photos = known["photos"]
    todo = pending(photos)
    random.shuffle(todo)  # a photo that hangs the NAS must not stand before the same others in every run
    tried = read = unsaved = 0
    with ThreadPoolExecutor(READERS) as pool:
        for i in range(0, len(todo), BATCH):
            if time.monotonic() - start > budget:
                break
            batch = todo[i:i + BATCH]
            got = 0
            for rel, d in zip(batch, pool.map(lambda rel: details(source, rel), batch)):
                if d:
                    photos[rel].update(d)
                    got += 1
            tried += len(batch)
            read += got
            unsaved += got
            if not got and not reachable(source):
                break
            if unsaved and time.monotonic() - saved > SAVE_EVERY:
                write_json(path, known)
                saved, unsaved = time.monotonic(), 0
    if unsaved:
        write_json(path, known)
    # Photos that cannot be read are tried again at the next quarter of an hour, not over and over now.
    return {"photos": len(photos), "pending": 0 if tried and not read else len(pending(photos))}


def folders_of(photos):
    out = {}
    for rel in sorted(photos):
        if not photos[rel].get("bad"):
            folder, name = rel.rsplit("/", 1)
            out.setdefault(folder, []).append(name)
    return out


def copy_for_screen(src, dst):
    """A JPEG of at most MAX_EDGE pixels, turned upright, with its colour profile and no other metadata."""
    with Image.open(src) as im:
        icc = im.info.get("icc_profile") if im.mode == "RGB" else None
        im.draft("RGB", (MAX_EDGE, MAX_EDGE))
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((MAX_EDGE, MAX_EDGE))
        im.info = {}
        tmp = ramka_pick.temporary(dst)
        im.save(tmp, "JPEG", quality=88, icc_profile=icc)
    os.replace(tmp, dst)


def looks_of(path):
    """The photo's look in its four rotations, 256 points each: is a spot brighter than the one right of it?
    A copy saved again, smaller or turned keeps it, whatever its name, size or date say. [] for a photo
    of nearly one brightness: two of those would look the same."""
    with Image.open(path) as im:
        im.draft("L", (256, 256))
        im = im.convert("L").resize((128, 128), Image.Resampling.BOX)
    low, high = im.resize((16, 16), Image.Resampling.BOX).getextrema()
    if high - low < PLAIN:
        return []
    out = []
    for turn in (None, Image.Transpose.ROTATE_90, Image.Transpose.ROTATE_180, Image.Transpose.ROTATE_270):
        small = (im if turn is None else im.transpose(turn)).resize((17, 16), Image.Resampling.BOX).tobytes()
        bits = (small[y * 17 + x] > small[y * 17 + x + 1] for y in range(16) for x in range(16))
        out.append(sum(bit << i for i, bit in enumerate(bits)))
    return out


def seen_before(path, looks, last):
    """Whether a photo that looks the same is among the `last` ones of `looks`; if not, it is added."""
    try:
        turned = looks_of(path)
    except Exception as e:  # the photo itself was just written: show it rather than stop
        print(f"look not read: {e}", file=sys.stderr)
        return False
    known = [int(old, 16) for old in (looks[-last:] if last else []) if old]
    if any((old ^ look).bit_count() <= SAME for old in known for look in turned):
        return True
    looks.append(f"{turned[0]:x}" if turned else "")
    del looks[:-ramka_pick.MEMORY]
    return False


def forget_half(looks, so_far):
    """Drop the older half of the looks, never those of the running series: where most photos are copies of
    each other, every look there is would be known, and no photo could ever come again."""
    del looks[:(max(len(looks) - so_far, 0) + 1) // 2]


def caption_entry(source, photo_dir, rel, known):
    """Copy one photo for the screen and return its entry for index.json; None when that fails."""
    name = hashlib.sha1(f"{rel}|{known['size']}|{known['mtime']}".encode("utf-8")).hexdigest()[:20]
    short = f"{SERIES_DIR}/{name}.jpg"
    try:
        if not os.path.exists(os.path.join(photo_dir, short)):
            copy_for_screen(os.path.join(source, rel), os.path.join(photo_dir, short))
        d = known if "date" in known else details(source, rel)
    except Exception as e:  # Pillow raises many kinds for a damaged file
        print(f"photo left out: {rel}: {e}", file=sys.stderr)
        return None
    if not d or d.get("bad"):
        return None
    folder = rel.rsplit("/", 1)[0]
    extra = {k: v for k, v in d.items() if k not in ("size", "mtime", "w", "h")}
    return {"path": short, "event": folder.rsplit("/", 1)[-1], "folder": folder, "width": d["w"], "height": d["h"], **extra}


def reachable(source):
    try:
        with os.scandir(source) as entries:
            return any(True for _ in entries)
    except OSError:
        return False


def answer(entries):
    first = entries[0] if entries else {"event": "", "folder": ""}
    return {"event": first["event"], "folder": first["folder"], "photos": [e["path"] for e in entries]}


def last_series(photo_dir):
    before = ramka_pick.load_state(os.path.join(photo_dir, "index.json"))
    return [p for p in before.get("photos", [])[:before.get("series", 0)]
            if os.path.exists(os.path.join(photo_dir, p["path"]))]


def pick(photo_dir, source, state_dir, count, chosen=(), again=ramka_pick.AGAIN_AFTER):
    os.makedirs(os.path.join(photo_dir, SERIES_DIR), exist_ok=True)
    index_path = os.path.join(photo_dir, "index.json")
    # One pick at a time: each removes the copies it does not know.
    if not lock(os.path.join(state_dir, ramka_pick.STATE_NAME + ".lock"), wait=10):
        return answer(last_series(photo_dir))
    last = last_series(photo_dir)
    if not reachable(source):
        print("source out of reach, the last series again", file=sys.stderr)
        return answer(last)
    photos = photos_now(source, state_dir)
    if not photos:
        print("no photos in the source", file=sys.stderr)
        return answer(last)
    every = folders_of(photos)
    folders = ramka_pick.choose(every, chosen)
    if not folders:
        return answer([])
    state_path = os.path.join(state_dir, ramka_pick.STATE_NAME)
    state = ramka_pick.fresh_state(ramka_pick.load_state(state_path), every)
    entries, start, copies = [], time.monotonic(), 0
    # An event with too few photos left, or with damaged ones and copies among them: the next one fills up.
    draws = ramka_pick.DRAWS + max(count, 0)
    for n in range(draws):
        before = len(entries)
        folder, names = ramka_pick.draw(folders, state, max(count, 0) - len(entries), again, len(entries))
        made = [caption_entry(source, photo_dir, f"{folder}/{n}", photos[f"{folder}/{n}"]) for n in names]
        for name, entry in zip(names, made):
            last_ones = ramka_pick.window(folders, again, len(entries))
            copy = entry and seen_before(os.path.join(photo_dir, entry["path"]), state["looks"], last_ones)
            copies += bool(copy)
            if entry and not copy:
                entries.append(entry)
            else:  # not on the screen, so it does not count among the photos shown
                state["shown"].remove(f"{folder}/{name}")
        if not names or len(entries) >= count or time.monotonic() - start > FILL:
            break
        if not any(made) and not reachable(source):
            break
        if copies and len(entries) == before and n >= ramka_pick.DRAWS // 2:
            forget_half(state["looks"], len(entries))
    if copies and len(entries) < count:
        forget_half(state["looks"], len(entries))
    if not entries:
        if reachable(source):
            ramka_pick.save_state(state_path, state)
        return answer(last)
    ramka_pick.save_state(state_path, state)
    now = {e["path"] for e in entries}
    kept = entries + [p for p in last if p["path"] not in now]
    write_json(index_path, {"generated": datetime.now().isoformat(timespec="seconds"), "count": len(kept),
                            "series": len(entries), "photos": kept})
    keep = {p["path"] for p in kept}
    for folder in (SERIES_DIR, OLD_SERIES_DIR):
        for name in os.listdir(os.path.join(photo_dir, folder)):
            if f"{folder}/{name}" not in keep:
                try:
                    os.remove(os.path.join(photo_dir, folder, name))
                except OSError:  # also the folder of the copies itself
                    pass
    return answer(entries)


def within(seconds, work, otherwise):
    """What work() returns, or otherwise() when it is not back in time. The thread is then left behind."""
    out = []

    def run():
        try:
            out.append(work())
        except Unreachable:
            print("source out of reach", file=sys.stderr)

    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(seconds)
    if thread.is_alive():
        print(f"no answer from the source in {seconds} s", file=sys.stderr)
    return out[0] if out else otherwise()


def main(argv):
    command, args = argv[0], argv[1:]
    if command == "pick":
        again, chosen = ramka_pick.options(args[4:])
        out = within(PICK_DEADLINE, lambda: pick(args[0], args[1], args[2], int(args[3]), chosen, again),
                     lambda: answer(last_series(args[0])))
    elif command == "index":
        out = within(INDEX_DEADLINE, lambda: index(*args), lambda: {"photos": 0, "pending": 0})
    else:
        out = within(INDEX_DEADLINE, lambda: ramka_pick.albums(folders_of(photos_now(*args))), lambda: {"albums": []})
    print(json.dumps(out, ensure_ascii=False))
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(0)  # not sys.exit: it would wait for readers that hang on the NAS


if __name__ == "__main__":
    main(sys.argv[1:])
