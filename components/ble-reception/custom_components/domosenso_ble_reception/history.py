"""Parse Bermuda receiver histories and retain bounded, clock-aware aggregates."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import math
import re

POLL_SECONDS = 10
HISTORY_LIMIT = 10  # Bermuda's v0.8.7 receiver history length.
OVERLAP_SECONDS = 120
HOUSEHOLD_COLOURS = (
    "#347aca", "#e07151", "#179777", "#9b6acb", "#b98314", "#b84c83", "#16869f", "#657a38",
    "#876bb2", "#307572", "#c44d59", "#4263ba", "#ad6941", "#577b97", "#a46792", "#886c36",
)
MAC_ADDRESS = re.compile(r"(?:[0-9a-f]{2}:){5}[0-9a-f]{2}")


@dataclass
class Snapshot:
    """Report from one scoped poll; addresses never leave the collector."""

    samples: set[tuple[str, str, float]]
    available: set[str]
    incomplete: set[str]
    capped: list[tuple[str, str, set[float]]]


def _positive(value):
    return type(value) in (int, float) and math.isfinite(value) and value > 0


def resolve_watches(watches, private_sources):
    """Resolve rotating addresses per poll and discard ambiguous ownership."""
    owners = defaultdict(set)
    for watch, config in watches.items():
        for selector in config["selectors"]:
            address = private_sources.get(selector) if selector.startswith("device_tracker.") else selector
            if isinstance(address, str) and MAC_ADDRESS.fullmatch(address.casefold()):
                owners[address.casefold()].add(watch)
    resolved = {watch: {"selectors": []} for watch in watches}
    for address, matches in owners.items():
        if len(matches) == 1:
            resolved[next(iter(matches))]["selectors"].append(address)
    return resolved


def parse_dump(dump, watches, receivers):
    """Read only histories of selected devices from configured, stamped receivers."""
    if not isinstance(dump, dict):
        return None
    owners = {selector.casefold(): watch for watch, config in watches.items() for selector in config["selectors"]}
    snapshot = Snapshot(set(), set(), set(), [])
    for selector, device in dump.items():
        watch = owners.get(selector.casefold()) if isinstance(selector, str) else None
        if watch is None or not isinstance(device, dict):
            continue
        adverts = device.get("adverts")
        if not isinstance(adverts, dict):
            snapshot.incomplete.update(receivers.values())
            continue
        snapshot.available.add(watch)
        for advert in adverts.values():
            if not isinstance(advert, dict):
                snapshot.incomplete.update(receivers.values())
                continue
            address = advert.get("scanner_address")
            scanner = address.casefold() if isinstance(address, str) else None
            if scanner not in receivers:
                continue
            area = receivers[scanner]
            stamps, rssis = advert.get("hist_stamp"), advert.get("hist_rssi")
            if (advert.get("scanner_sends_stamps") is not True or advert.get("area_id") != area
                or not isinstance(stamps, list) or not isinstance(rssis, list) or len(stamps) != len(rssis)):
                snapshot.incomplete.add(area)
                continue
            valid = [stamp for stamp, rssi in zip(stamps, rssis, strict=True)
                     if _positive(stamp) and type(rssi) in (int, float) and math.isfinite(rssi)]
            if len(valid) != len(stamps):
                snapshot.incomplete.add(area)
            if len(valid) >= HISTORY_LIMIT:
                snapshot.capped.append((watch, scanner, set(valid)))
            snapshot.samples.update((watch, scanner, stamp) for stamp in valid)
    return snapshot


def _stamp(value):
    return datetime.fromtimestamp(value, timezone.utc).isoformat()


def _minute(value):
    return int(value // 60)


class History:
    """Keep minute bins and only enough fingerprints to de-duplicate a short overlap."""

    def __init__(self, watches, receivers, *, now, monotonic, saved=None, retention_days=14,
                 untracked_people=None):
        saved = saved or {}
        self.watches = watches
        self.people = self._roster(untracked_people or {})
        self.receivers = receivers
        self.areas = sorted(set(receivers.values()))
        self._scanner_keys = {scanner: sha256(scanner.encode()).hexdigest() for scanner in receivers}
        self.retention_days = retention_days
        self._retained_since = None
        self.first_at = min(now, saved.get("first_at", now))
        self.minutes = saved.get("minutes", {})
        self.available = set(saved.get("available", []))
        self.offline = set(saved.get("offline", []))
        self.epoch = now - monotonic
        self._floor = monotonic
        self._seen = {}
        if monotonic >= saved.get("monotonic", 0) and abs(self.epoch - saved.get("epoch", math.inf)) <= 5:
            self._floor = saved["floor"]
            self._seen = {key: set(stamps) for key, stamps in saved["seen"].items()}
        self._prune(now, monotonic)

    def _roster(self, untracked):
        roster = {**self.watches, **untracked}
        taken = {entry["colour"].lower() for entry in roster.values() if "colour" in entry}
        people = {}
        for person, entry in sorted(roster.items()):
            colour = entry.get("colour")
            if colour is None:
                slot = int.from_bytes(sha256(person.encode()).digest()[:2]) % len(HOUSEHOLD_COLOURS)
                choices = HOUSEHOLD_COLOURS[slot:] + HOUSEHOLD_COLOURS[:slot]
                colour = next((item for item in choices if item not in taken), choices[0])
                taken.add(colour)
            people[person] = {
                "id": person, "label": entry["label"], "colour": colour,
                "tracked": person in self.watches, "provisional": entry.get("provisional", False),
            }
        return [people[key] for key in roster]

    def _household_window(self, start, end, span):
        start = max(start, end - span)
        areas = set(self.areas)
        attributed = {watch: defaultdict(int) for watch in self.watches}
        ties = defaultdict(int)
        incomplete = end - start < span
        for minute in range(start, end):
            bucket = self.minutes.get(str(minute), {})
            if len(bucket.get("polls", [])) < 60 // POLL_SECONDS or bucket.get("missing") or bucket.get("watch_gaps"):
                incomplete = True
            for watch, counts in bucket.get("counts", {}).items():
                if watch not in self.watches:
                    continue
                positive = {area: count for area, count in counts.items() if area in areas and count > 0}
                peak = max(positive.values(), default=0)
                leaders = [area for area, count in positive.items() if count == peak]
                if len(leaders) == 1:
                    attributed[watch][leaders[0]] += 1
                elif leaders:
                    ties[watch] += 1
        return {
            "start": _stamp(start * 60), "end": _stamp(end * 60), "coverage_incomplete": incomplete,
            "people": {
                watch: {"minutes": dict(minutes), "ambiguous_minutes": ties[watch],
                        "no_sample_minutes": end - start - sum(minutes.values()) - ties[watch]}
                for watch, minutes in attributed.items()
            },
        }

    def _prune(self, now, monotonic):
        earliest = _minute(now - self.retention_days * 86400)
        if earliest != self._retained_since:
            self.minutes = {key: bucket for key, bucket in self.minutes.items() if int(key) >= earliest}
            self._retained_since = earliest
        cutoff = monotonic - OVERLAP_SECONDS
        for key, stamps in list(self._seen.items()):
            remaining = {stamp for stamp in stamps if stamp >= cutoff}
            if remaining:
                self._seen[key] = remaining
            else:
                del self._seen[key]

    def _bucket(self, when):
        return self.minutes.setdefault(str(_minute(when)), {"counts": {}, "polls": [], "partial": [], "missing": []})

    def record(self, snapshot, online, *, now, monotonic):
        """Add a poll and its coverage, without turning cached or disconnected data into samples."""
        epoch = now - monotonic
        if abs(self.epoch - epoch) > 5:
            self.epoch = epoch
            self._floor = monotonic
            self._seen.clear()
        self._prune(now, monotonic)
        coverage = self._bucket(now)
        self.offline = {area for scanner, area in self.receivers.items() if scanner not in online}
        if snapshot is None:
            self.available.clear()
            coverage["missing"] = self.areas[:]
            return

        self.available = snapshot.available
        coverage["watch_gaps"] = sorted(set(coverage.get("watch_gaps", [])) | (self.watches.keys() - self.available))
        slot = int(now % 60) // POLL_SECONDS
        if slot not in coverage["polls"]:
            coverage["polls"].append(slot)
        missing = snapshot.incomplete | self.offline
        for watch, scanner, stamps in snapshot.capped:
            key = f"{watch}/{self._scanner_keys[scanner]}"
            if min(stamps) > self._floor and stamps.isdisjoint(self._seen.get(key, ())):
                missing.add(self.receivers[scanner])
        if missing and slot not in coverage["partial"]:
            coverage["partial"].append(slot)
        coverage["missing"] = sorted(set(coverage["missing"]) | missing)

        for watch, scanner, stamp in snapshot.samples:
            if stamp <= self._floor or stamp < monotonic - OVERLAP_SECONDS or stamp > monotonic:
                continue
            seen = self._seen.setdefault(f"{watch}/{self._scanner_keys[scanner]}", set())
            if stamp in seen:
                continue
            seen.add(stamp)
            area = self.receivers[scanner]
            counts = self._bucket(now - (monotonic - stamp))["counts"].setdefault(watch, {})
            counts[area] = counts.get(area, 0) + 1

    def checkpoint(self, now, monotonic):
        self._prune(now, monotonic)
        return {"first_at": self.first_at, "epoch": self.epoch, "monotonic": monotonic, "floor": self._floor,
                "seen": {key: sorted(stamps) for key, stamps in self._seen.items()},
                "minutes": self.minutes, "available": sorted(self.available), "offline": sorted(self.offline)}

    def report(self, now):
        """Publish only completed one-minute bins from the rolling day."""
        end = _minute(now)
        start = max(_minute(self.first_at), end - 1440)
        buckets = [bucket for key, bucket in self.minutes.items() if start <= int(key) < end]
        watch_gaps = {watch for bucket in buckets for watch in bucket.get("watch_gaps", [])}
        totals = defaultdict(lambda: defaultdict(int))
        minutes = defaultdict(lambda: defaultdict(int))
        for bucket in buckets:
            for watch, areas in bucket["counts"].items():
                for area, count in areas.items():
                    totals[watch][area] += count
                    minutes[watch][area] += 1
        latest = self.minutes.get(str(end - 1), {})
        latest_counts = latest.get("counts", {})
        latest_incomplete = (len(latest.get("polls", [])) < 60 // POLL_SECONDS
                             or bool(latest.get("missing")))
        return {
            "window_start": _stamp(start * 60), "window_end": _stamp(end * 60),
            "receivers": self.areas,
            "devices": [
                {"label": config["label"], "provisional": config.get("provisional", False),
                 "available": watch in self.available, "coverage_incomplete": watch in watch_gaps,
                 "counts": {area: totals[watch][area] for area in self.areas},
                 "minutes": {area: minutes[watch][area] for area in self.areas},
                 "latest_window": {
                     "start": _stamp((end - 1) * 60),
                     "end": _stamp(end * 60),
                     "counts": {area: latest_counts.get(watch, {}).get(area, 0) for area in self.areas},
                     "coverage_incomplete": latest_incomplete or watch in latest.get("watch_gaps", []),
                 }}
                for watch, config in self.watches.items()
            ],
            "household": {"people": self.people, "windows": {
                "hour": self._household_window(start, end, 60),
                "day": self._household_window(start, end, 1440),
            }},
            "coverage": {"expected_polls": (end - start) * (60 // POLL_SECONDS),
                         "successful_polls": sum(len(bucket["polls"]) for bucket in buckets),
                         "incomplete_polls": sum(len(bucket["partial"]) for bucket in buckets),
                         "incomplete_areas": sorted({area for bucket in buckets for area in bucket["missing"]}),
                         "offline_receivers": sorted(self.offline)},
        }
