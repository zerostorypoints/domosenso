"""Fictional listening history (SPEC-068): two weeks of hourly long-term statistics for the media screen's
totals, the room level and the hearing dose, imported once Home Assistant has started, so Pocket's Week and
Sound views show figures the recorder would take weeks to gather. Made up from a fixed pattern; nothing is
measured and nothing comes from a real home."""
from __future__ import annotations

from datetime import timedelta

from homeassistant.components.recorder.models import StatisticMeanType
from homeassistant.components.recorder.statistics import async_import_statistics
from homeassistant.util import dt as dt_util

P = 'living_room'
# Each source's share of an evening's listening, and the quality each one plays in.
SOURCES = {'spotify': 0.42, 'qobuz': 0.27, 'vinyl': 0.19, 'radio': 0.12}
QUALITY = {'spotify': 'lossy', 'qobuz': 'hires', 'vinyl': 'cd', 'radio': 'lossless'}
DOSE = 'sensor.living_room_media_sound_dose'     # media-screen's integration of the sound energy (prefix living_room_media)
LEVEL = 'sensor.living_room_music_level'
WEEK = 'sensor.living_room_listening_week'          # media-screen's hours_week


def _hours_listened(day: int, hour: int) -> float:
    """Hours of music in one clock hour: evenings, longer on weekends, a quiet Monday."""
    weekday = day % 7
    if 19 <= hour <= 22:
        return [0.4, 0.8, 0.9, 0.7, 1.0, 1.0, 0.9][weekday] * (0.6 if hour == 22 else 1.0)
    if weekday >= 5 and 14 <= hour <= 17:
        return 0.5
    if 7 <= hour <= 8:
        return 0.3
    return 0.0


def _level(listened: float, hour: int) -> tuple[float, float, float]:
    """The room's mean, min and max dB in an hour."""
    if not listened:
        return (34.0, 31.0, 41.0) if hour < 7 else (42.0, 36.0, 55.0)
    mean = 62.0 + 12.0 * listened
    return mean, mean - 18.0, mean + 8.0 + (2.0 if hour == 21 else 0.0)


def _rows(now):
    """Hourly rows from two weeks ago to the hour before now (local time)."""
    start = (now - timedelta(days=14)).replace(minute=0, second=0, microsecond=0)
    hours = int((now.replace(minute=0, second=0, microsecond=0) - start).total_seconds() // 3600)
    for k in range(hours):
        at = start + timedelta(hours=k)
        yield at, _hours_listened(at.toordinal(), at.hour)


def _meta(statistic_id, unit, mean=False):
    return {'statistic_id': statistic_id, 'source': 'recorder', 'name': None, 'unit_of_measurement': unit,
            'unit_class': None, 'has_sum': not mean,
            'mean_type': StatisticMeanType.ARITHMETIC if mean else StatisticMeanType.NONE}


def import_listening(hass) -> None:
    now = dt_util.now()
    sums = {f'sensor.{P}_listening_{s}_total': 0.0 for s in SOURCES}
    sums |= {f'sensor.{P}_listening_{q}_total': 0.0 for q in set(QUALITY.values())}
    sums[DOSE] = 0.0
    rows = {sid: [] for sid in sums}
    level = []
    for at, listened in _rows(now):
        for source, share in SOURCES.items():
            sums[f'sensor.{P}_listening_{source}_total'] += listened * share
            sums[f'sensor.{P}_listening_{QUALITY[source]}_total'] += listened * share
        mean, low, high = _level(listened, at.hour)
        # Pa2h: 4e-10 * 10^(dB/10) Pa2 for the part of the hour music played (WHO-ITU H.870's energy).
        sums[DOSE] += 4e-10 * 10 ** (mean / 10) * listened
        for sid, total in sums.items():
            # The dose's state stays 0: the integration sensor restarts from it, so the recorder's own
            # next hour does not count the imported sum twice. The totals carry no state_class.
            rows[sid].append({'start': at, 'sum': round(total, 6), 'state': 0.0 if sid == DOSE else round(total, 6)})
        level.append({'start': at, 'mean': mean, 'min': low, 'max': high})
    for sid, data in rows.items():
        async_import_statistics(hass, _meta(sid, 'Pa²h' if sid == DOSE else 'h'), data)
    async_import_statistics(hass, _meta(LEVEL, 'dB', mean=True), level)
    # This week's hours as a weekly utility meter would hold them (its last_period last week's), from the
    # same history, so the Week view's total agrees with its sources.
    monday = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=now.weekday())
    week = sum(h for at, h in _rows(now) if at >= monday)
    last = sum(h for at, h in _rows(now) if monday - timedelta(days=7) <= at < monday)
    hass.states.async_set(WEEK, f'{week:.1f}', {'friendly_name': 'Listening this week', 'unit_of_measurement': 'h',
                                                'last_period': f'{last:.1f}'})
