#!/usr/bin/env python3
"""Run the notices hub (SPEC-077) on a throwaway Home Assistant and check what the offline tests cannot.

Builds a temporary catalog from the real `notices` component and the fixture `demo-sensor` (its seven
kinds plus one reminder kind whose ceiling is `alarm`, added in the copy only), a temporary home that
renders both with `domosenso render --catalog-dev`, and a stub producer: `sensor.demo_sensor_notices`, a
trigger-based template sensor whose `notices` come from the event `demo_notices_set`. Starts the pinned
Home Assistant image in docker on a free local port, sends the fixture notices with their timestamps
moved to now, and drives the hub through REST: responses through `script.domosenso_notice_respond`,
policy through `script.domosenso_notice_set_policy`, the helpers through their services, and one
`homeassistant.restart`. Prints `ok` or `FAIL` per assertion with what it expected and saw; exits 1 on
any failure.

A second pass renders the demo home's `notices`, `climate-air`, `plants`, `weather`, `ramka` and `watchdog`
(its inputs in examples/demo-home) from this catalog's working tree and runs them with the demo's
fictional integration (custom_components/domosenso_demo, its states from demo.json as the dev home has
them): the real producers judge a CO2 reading, a plant's moisture and the wind level, and their notices
go through the hub; the Ramka's own producer (`sensor.ramka_notices`) is read by the hub, and the Ramka's
attention sensor shows the same CO2 reading as an `air_<room>` item beside the hub's `climate-air.co2_high`.
The watchdog judges a low battery, a sensor whose last reading is ten hours old and a watched entity that
is missing; its `unavailable` needs at least an hour and is left to tests/test_watchdog.py. The same pass
checks climate-air's seeded list (sensor.climate_air_seeded): the seed hands it its ids, a 0.3.x list in
the input_text alone seeds nothing again, and after the restart and after a template and automation
reload the ids are restored and a helper set by hand keeps its value. Talks to no other Home Assistant
and always removes its containers.

    uv run tools/notices-hub-check.py
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import yaml

from domosenso_cli import main as cli
from notices import validate_notice, validate_receipt

ROOT = Path(__file__).resolve().parents[1]
IMAGE = 'homeassistant/home-assistant:2026.12.2'  # the image of tools/lights-presence-check.py
FIXTURE_SENSOR = ROOT / 'tests/fixtures/catalog/components/demo-sensor'
FIXTURE_NOTICES = ROOT / 'tests/fixtures/notices'
HUB = 'sensor.domosenso_notices'
STARTED = 'sensor.check_started'
RECEIPTS = 'sensor.domosenso_notice_receipts'
POLICY = 'sensor.domosenso_notice_policy'
CONFIG = """homeassistant:
  name: Notices hub check
  time_zone: UTC
  latitude: 0
  longitude: 0
  elevation: 0
  unit_system: metric
  packages: !include_dir_named packages
http:
api:
onboarding:
person:
recorder:
  commit_interval: 1
automation:
script:
"""
# Home Assistant ends with code 100 on homeassistant.restart and leaves starting again to its
# supervisor (s6 in the image, bypassed here as in tools/lights-presence-check.py): this loop is that.
RUN = 'while :; do python -m homeassistant -c /config --skip-pip; [ $? -eq 100 ] || exit; done'
# The producer a component would provide (SPEC-077 "The producer's carrier"), fed by an event.
PRODUCER = """template:
  - triggers:
      - trigger: event
        event_type: demo_notices_set
    sensor:
      - name: Demo sensor notices
        unique_id: demo_sensor_notices
        default_entity_id: sensor.demo_sensor_notices
        state: "{{ trigger.event.data.notices | count }}"
        attributes:
          component: demo-sensor
          notices: "{{ trigger.event.data.notices }}"
  # The start of this Home Assistant process: the check tells a restart from the old process by it.
  - triggers:
      - trigger: homeassistant
        event: start
    sensor:
      - name: Check started
        unique_id: check_started
        default_entity_id: sensor.check_started
        state: "{{ now().isoformat() }}"
"""
# A finished timer's reminder asks for `alarm`; the fixture's kinds stop at `interrupt`.
ALARM_KIND = {
    'id': 'demo-sensor.timer_finished', 'stability': 'experimental', 'revision': 1, 'class': 'reminder',
    'subject': 'device', 'severity': ['warning'], 'attention': 'alarm', 'certainty': ['observed'],
    'actions': [{'id': 'open', 'type': 'open', 'page': 'status'}], 'expires_after': 'PT1H',
    'text': {'title_key': 'notice.timer_finished.title', 'body_key': 'notice.timer_finished.body'}}
ALARM_TEXT = {'title': 'Timer finished', 'body': 'The workshop timer has finished.'}

CONDITION = 'demo-sensor.sensor_stale/device:sensor.workshop_co2'
STRUCK = 'demo-sensor.co2_high/room:living_room'
CRITICAL = 'demo-sensor.co2_high/room:workshop'
EVENT = 'demo-sensor.cycle_finished/device:workshop_machine'
EXPIRING = 'demo-sensor.cycle_finished/device:workshop_dryer'
SUGGESTION = 'demo-sensor.air_now/room:living_room'
QUESTION = 'demo-sensor.what_is_this/device:workshop_unknown'
ALARM = 'demo-sensor.timer_finished/device:workshop_timer'
UNKNOWN = 'demo-sensor.not_declared/room:workshop'
# An id the receipts would refuse (upper case): the hub drops the notice as malformed.
BAD_ID = 'demo-sensor.co2_high/room:Workshop'

# --- the second pass: the demo home's producers (SPEC-078) ---
DEMO = ROOT / 'examples/demo-home'
DEMO_COMPONENTS = ['notices', 'climate-air', 'plants', 'weather', 'ramka', 'watchdog']
CLIMATE, PLANTS, WEATHER = 'sensor.climate_air_notices', 'sensor.plants_notices', 'sensor.weather_notices'
RAMKA = 'sensor.ramka_notices'
WATCHDOG = 'sensor.watchdog_notices'
PRODUCERS = [CLIMATE, PLANTS, WEATHER, RAMKA, WATCHDOG]
KINDS = sorted(['climate-air.co2_high', 'plants.dry', 'weather.warning', 'weather.wind',
                'ramka.charger', 'ramka.contact_open', 'ramka.dishwasher_rinse_aid',
                'watchdog.silent', 'watchdog.unavailable', 'watchdog.battery_low', 'watchdog.watched'])
KIND_INDEX = 'sensor.domosenso_notice_kinds'
PREFIX = yaml.safe_load((DEMO / 'inputs/ramka.yaml').read_text())['prefix']
ATTENTION, AIR_HIGH = f'sensor.{PREFIX}_attention', f'input_number.{PREFIX}_air_co2_high'
# A fictional dishwasher the check gives the Ramka's copy of the inputs: the rinse aid rule has no delay.
DISH = {'entity': 'sensor.check_dishwasher_state', 'claimable': 'binary_sensor.check_dishwasher_claimable',
        'cycles': 'sensor.check_dishwasher_cycles', 'rinse_aid': 'binary_sensor.check_dishwasher_rinse_aid'}
DISH_ID = 'ramka.dishwasher_rinse_aid/device:dishwasher'
# The watchdog's subjects, the check's own: a battery under the limit (15 %), a measurement whose last
# reading (`observed_at`, as the Android BLE bridge gives it) is older than the default 6 h, and a watched
# entity that does not exist, out of its good state after a minute. No device: the subject is the entity.
LOW_BATTERY, OLD_READING, WATCHED = 'sensor.check_battery', 'sensor.check_old_temperature', 'binary_sensor.check_receiver_scanning'
POOR = 'input_number.climate_air_co2_poor'
WIND_LEVEL = 'sensor.weather_wind_level'
WIND = 'weather.wind'
# The demo's integration publishes its baseline states before Home Assistant starts, and again after a
# restart; the weather entity is its platform's, changed by a scene (its `scenario` service).
DEMO_CONFIG = CONFIG + """domosenso_demo:
weather:
  - platform: domosenso_demo
frontend:
  themes: !include_dir_merge_named themes
"""
STARTED_SENSOR = """template:
  - triggers:
      - trigger: homeassistant
        event: start
    sensor:
      - name: Check started
        unique_id: check_started
        default_entity_id: sensor.check_started
        state: "{{ now().isoformat() }}"
"""
HIGH_CO2, LOW_CO2, MOIST, DRY = 1500, 600, 40, 12
# climate-air's seeded list (0.4.1): the sensor, the 0.3.x input_text, a value a person sets.
SEEDED, LEGACY, BY_HAND = 'sensor.climate_air_seeded', 'input_text.climate_air_seeded', 17.5
# The scenes this check gives the demo's integration: a gale, the wind speed gone, a calm.
WIND_SCENES = {'check_gale': 80, 'check_no_wind': None, 'check_calm': 5}


class Failure(Exception):
    pass


class HA:
    def __init__(self, url):
        self.url, self.token = url, None

    def call(self, path, data=None, method=None, auth=True, timeout=30):
        headers = {'Content-Type': 'application/json'}
        if auth:
            headers['Authorization'] = f'Bearer {self.token}'
        body = json.dumps(data).encode() if data is not None else None
        with urlopen(Request(self.url + path, data=body, headers=headers, method=method), timeout=timeout) as r:
            return json.load(r)

    def wait_ready(self, timeout=180):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                return self.call('/api/onboarding', auth=False)
            except (URLError, OSError, ValueError):
                time.sleep(1)
        raise Failure('Home Assistant did not start')

    def onboard(self):
        client = self.url + '/'
        result = self.call('/api/onboarding/users', {
            'client_id': client, 'name': 'Check', 'username': 'check',
            'password': secrets.token_urlsafe(24), 'language': 'en'}, auth=False)
        req = Request(self.url + '/auth/token', data=urlencode({
            'grant_type': 'authorization_code', 'code': result['auth_code'], 'client_id': client}).encode())
        with urlopen(req, timeout=10) as r:
            self.token = json.load(r)['access_token']

    def get(self, entity):
        try:
            return self.call(f'/api/states/{entity}')
        except (HTTPError, URLError, OSError, ValueError):
            return None

    def attr(self, entity, name):
        found = self.get(entity)
        return (found or {}).get('attributes', {}).get(name)

    def service(self, domain, service, **data):
        return self.call(f'/api/services/{domain}/{service}', data)

    def fire(self, event, data):
        self.call(f'/api/events/{event}', data)


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


# --- the temporary catalog, home and Home Assistant configuration ---------------------------------

def git(repo, *args):
    subprocess.run(['git', '-c', 'user.name=check', '-c', 'user.email=check@localhost', '-C', str(repo), *args],
                   check=True, capture_output=True)


def build_home(work: Path) -> tuple[Path, dict]:
    """Renders `notices` and the fixture `demo-sensor` into a temporary home; returns its Home Assistant
    config directory and the kinds of its index (`www/domosenso/notices/kinds.json`)."""
    catalog = work / 'catalog'
    shutil.copytree(ROOT / 'components/notices', catalog / 'components/notices')
    sensor = catalog / 'components/demo-sensor'
    shutil.copytree(FIXTURE_SENSOR, sensor)
    kinds = yaml.safe_load((sensor / 'notices.yaml').read_text())
    kinds['kinds'].append(ALARM_KIND)
    (sensor / 'notices.yaml').write_text(yaml.safe_dump(kinds, sort_keys=False))
    strings = json.loads((sensor / 'translations/en.json').read_text())
    strings['notice']['timer_finished'] = ALARM_TEXT
    (sensor / 'translations/en.json').write_text(json.dumps(strings, ensure_ascii=False))
    git(catalog, 'init', '-q', '-b', 'main')
    git(catalog, 'add', '-A')
    git(catalog, 'commit', '-q', '-m', 'check catalog')

    home = work / 'home'
    (home / 'domosenso').mkdir(parents=True)
    (home / 'domosenso/notices.inputs.yaml').write_text('{}\n')
    (home / 'domosenso/demo-sensor.inputs.yaml').write_text('{}\n')
    (home / 'domosenso.yaml').write_text(yaml.safe_dump({
        'catalog': str(catalog), 'config_dir': 'config', 'esphome_dir': 'esphome', 'targets': {},
        'components': {'notices': {'inputs': 'domosenso/notices.inputs.yaml', 'langs': ['en']},
                       'demo-sensor': {'inputs': 'domosenso/demo-sensor.inputs.yaml', 'langs': ['en']}}}))
    config = home / 'config'
    (config / 'packages').mkdir(parents=True)
    (config / 'configuration.yaml').write_text(CONFIG)
    (config / 'packages/demo_sensor_producer.yaml').write_text(PRODUCER)
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = cli.main(['--home', str(home), 'render', '--catalog-dev', str(catalog), 'notices', 'demo-sensor'])
    if code:
        raise Failure(f'domosenso render exited {code}:\n{out.getvalue()}')
    for needed in ('packages/notices.yaml', 'packages/domosenso_notice_kinds.yaml', 'www/domosenso/notices/kinds.json'):
        if not (config / needed).is_file():
            raise Failure(f'render left no {needed}')
    return config, json.loads((config / 'www/domosenso/notices/kinds.json').read_text())['kinds']


# --- the notices the producer sends ----------------------------------------------------------------

def stamp(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat(timespec='seconds')


def moved(notice: dict, updated: datetime) -> dict:
    """The notice with every timestamp moved by the same amount, so that `updated` is `updated`."""
    notice = copy.deepcopy(notice)
    delta = updated - datetime.fromisoformat(notice['updated'])

    def shift(value):
        return stamp(datetime.fromisoformat(value) + delta) if isinstance(value, str) else value

    for key in ('since', 'updated'):
        notice[key] = shift(notice[key])
    notice['time'] = {k: shift(v) for k, v in notice['time'].items()}
    for fact in notice.get('facts') or []:
        if 'at' in fact:
            fact['at'] = shift(fact['at'])
    return notice


def fixture(name: str) -> dict:
    return json.loads((FIXTURE_NOTICES / f'{name}.json').read_text())


def producer_notices(now: datetime) -> list[dict]:
    """One notice of each class from the fixtures, the demo-sensor example of a second condition, a
    critical notice of the condition's kind, an alarm reminder, one of a kind the index does not have
    and one whose id the receipts would refuse."""
    updated = now - timedelta(minutes=1)
    out = [moved(fixture(name), updated) for name in
           ('condition', 'event', 'reminder', 'activity', 'suggestion', 'question')]
    out.append(moved(json.loads((FIXTURE_SENSOR / 'notices/examples/sensor_stale.json').read_text()), updated))

    alarm = fixture('reminder')
    alarm.update({'id': ALARM, 'kind': 'demo-sensor.timer_finished', 'occurrence': 'timer-1',
                  'subject': {'type': 'device', 'key': 'workshop_timer'}, 'severity': 'warning',
                  'attention': 'alarm', 'since': stamp(updated), 'updated': stamp(updated),
                  'time': {'due': stamp(updated), 'expires': stamp(updated + timedelta(hours=1)), 'stale_after': None},
                  'text': {'title_key': 'notice.timer_finished.title', 'body_key': 'notice.timer_finished.body', 'vars': {}}})
    out.append(alarm)

    critical = moved(fixture('condition'), updated)
    critical.update({'id': CRITICAL, 'subject': {'type': 'room', 'key': 'workshop'}, 'severity': 'critical'})
    out.append(critical)

    unknown = moved(fixture('condition'), updated)
    unknown.update({'id': UNKNOWN, 'kind': 'demo-sensor.not_declared', 'subject': {'type': 'room', 'key': 'workshop'}})
    out.append(unknown)

    bad = moved(fixture('condition'), updated)
    bad.update({'id': BAD_ID, 'subject': {'type': 'room', 'key': 'Workshop'}})
    out.append(bad)
    return out


def expiring_notice(now: datetime) -> dict:
    """A second event of the cycle kind that expires 60 s after `now`."""
    expiring = moved(fixture('event'), now - timedelta(minutes=1))
    expiring.update({'id': EXPIRING, 'occurrence': 'run-0413', 'subject': {'type': 'device', 'key': 'workshop_dryer'}})
    expiring['time']['expires'] = stamp(now + timedelta(seconds=60))
    return expiring


# --- assertions ------------------------------------------------------------------------------------

class Check:
    def __init__(self, ha: HA):
        self.ha, self.failures, self.count = ha, [], 0

    def result(self, name: str, ok: bool, expected: str, seen) -> bool:
        self.count += 1
        if ok:
            print(f'ok   {name}: {expected}')
        else:
            print(f'FAIL {name}: expected {expected}, saw {seen!r}')
            self.failures.append(name)
        return ok

    def until(self, name, probe, test, expected, timeout=20):
        """Polls `probe()` until `test(value)` holds or the deadline passes; reports either."""
        deadline = time.monotonic() + timeout
        value = None
        while True:
            try:
                value = probe()
            except (HTTPError, URLError, OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
                value = f'<{type(exc).__name__}: {exc}>'
            try:
                good = bool(test(value))
            except (KeyError, TypeError, AttributeError, IndexError):
                good = False
            if good or time.monotonic() >= deadline:
                return self.result(name, good, expected, value)
            time.sleep(1)

    # what the hub shows
    def notices(self):
        return self.ha.attr(HUB, 'notices') or []

    def notice(self, nid):
        return next((n for n in self.notices() if n.get('id') == nid), None)

    def hub(self, nid):
        found = self.notice(nid)
        return found.get('hub') if found else None

    def receipts(self):
        return self.ha.attr(RECEIPTS, 'receipts') or []

    def respond(self, **fields):
        self.ha.service('script', 'domosenso_notice_respond', **fields)

    def receipt_count_after(self, before: int, timeout=10) -> bool:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if len(self.receipts()) > before:
                return True
            time.sleep(0.5)
        return False


def wait_running(ha: HA, what: str, timeout=180):
    """Until Home Assistant has started: a trigger-based template entity listens only from then on."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            if ha.call('/api/config').get('state') == 'RUNNING':
                return
        except (HTTPError, URLError, OSError, ValueError):
            pass
        time.sleep(1)
    raise Failure(f'Home Assistant was not running {what}')


def started(ha: HA):
    return (ha.get(STARTED) or {}).get('state')


def restart(ha: HA, c: 'Check'):
    """homeassistant.restart, then until a new process runs: `sensor.check_started` takes the start
    time of each process, so the old process answering RUNNING does not count."""
    before = started(ha)
    try:
        ha.service('homeassistant', 'restart')
    except (HTTPError, URLError, OSError, ValueError):
        pass  # the connection may close as Home Assistant stops
    deadline = time.monotonic() + 180
    after = before
    while time.monotonic() < deadline:
        after = started(ha)
        if after not in (before, None, 'unknown', 'unavailable'):
            break
        time.sleep(1)
    wait_running(ha, 'after homeassistant.restart')
    if not c.result('restart: a new Home Assistant process runs', after not in (before, None, 'unknown', 'unavailable'),
                    f'sensor.check_started changed from {before}', after):
        raise Failure('Home Assistant did not restart; the assertions after it would read the old process')


def ha_now(ha: HA) -> datetime:
    """Home Assistant's clock, through a template: the container's clock may differ from this one's."""
    text = urlopen(Request(ha.url + '/api/template', data=json.dumps({'template': '{{ now().isoformat() }}'}).encode(),
                           headers={'Authorization': f'Bearer {ha.token}', 'Content-Type': 'application/json'}),
                   timeout=10).read().decode()
    return datetime.fromisoformat(text.strip())


def cases(ha: HA, kinds: dict) -> Check:
    c = Check(ha)
    now = ha_now(ha)
    sent = producer_notices(now)
    ha.fire('demo_notices_set', {'notices': sent})
    c.until('producer read through the index', lambda: len(c.notices()),
            lambda n: n == len(sent) - 2, f'{len(sent) - 2} notices (all but the unknown kind and the bad id)')

    # 1. One notice of each class, each with a hub object of five keys.
    def classes():
        shown = {n['class']: n for n in c.notices()}
        return {k: sorted(v.get('hub', {})) for k, v in shown.items()}
    c.until('1 one notice of each class with a hub', classes,
            lambda v: sorted(v) == sorted(['condition', 'event', 'reminder', 'activity', 'suggestion', 'question'])
            and all(keys == ['acknowledged', 'attention', 'hidden', 'hidden_until', 'stale'] for keys in v.values()),
            'the six classes, each hub {attention, hidden, hidden_until, acknowledged, stale}')

    # 2. A kind the index does not have is dropped.
    c.until('2 undeclared kind dropped', lambda: ha.attr(HUB, 'dropped'),
            lambda d: {'id': UNKNOWN, 'producer': 'sensor.demo_sensor_notices', 'reason': 'unknown_kind'} in d,
            f'dropped has {UNKNOWN} with unknown_kind')

    # 2a. An id the receipts would refuse is dropped as malformed, not listed with buttons no answer reaches.
    c.until('2a an id the receipts refuse dropped as malformed', lambda: (ha.attr(HUB, 'dropped'), c.notice(BAD_ID)),
            lambda v: {'id': BAD_ID, 'producer': 'sensor.demo_sensor_notices', 'reason': 'malformed'} in v[0] and v[1] is None,
            f'dropped has {BAD_ID} with malformed, not listed')

    # 14. A daily cap of 0 is no interrupt at all, before any presented receipt exists.
    cap = 'input_number.domosenso_notices_interrupts_per_day'
    ha.service('input_number', 'set_value', entity_id=cap, value=0)
    c.until('14 a cap of 0 with no presented receipt: interrupt lowered, alarm kept',
            lambda: (c.hub(EVENT)['attention'], c.hub(ALARM)['attention'], ha.attr(RECEIPTS, 'presented')),
            lambda v: v[:2] == ('glance', 'alarm') and v[2] is None, 'event glance, timer alarm, no presented yet')
    ha.service('input_number', 'set_value', entity_id=cap, value=6)
    c.until('14 a cap of 6: the interrupt is back', lambda: c.hub(EVENT)['attention'],
            lambda v: v == 'interrupt', 'event interrupt')

    # 11. The very first response the receipts sensor sees (`this` has no attributes yet), called with
    # this check's user: the payload as Home Assistant types it and the person the lookup finds.
    question = c.notice(QUESTION)
    c.respond(id=QUESTION, response='answer', value='printer')
    stored = c.receipt_count_after(0)
    receipt = c.receipts()[-1] if stored else None
    problems = validate_receipt(receipt, question) if receipt and question else ['no receipt or no notice']
    c.result('11 first receipt stored, valid, revision filled from the live notice',
             stored and not problems and receipt.get('revision') == question.get('revision')
             and receipt.get('surface') == 'script',
             f'one receipt valid against the question, revision {question and question.get("revision")}, surface script',
             {'receipt': receipt, 'problems': problems})
    print(f'     person on the stored receipt: {receipt.get("person") if receipt else None!r} '
          f'(persons: {[s["entity_id"] for s in ha.call("/api/states") if s["entity_id"].startswith("person.")]})')

    # 6. Quiet hours over now: an interrupt is glance, an alarm stays alarm. The window is now ± 10 min,
    # so it spans midnight only within ten minutes of it; the output says which form ran.
    c.until('6 before quiet hours: interrupt and alarm', lambda: (c.hub(EVENT)['attention'], c.hub(ALARM)['attention']),
            lambda v: v == ('interrupt', 'alarm'), 'event interrupt, timer alarm')
    local = ha_now(ha)
    start, end = local - timedelta(minutes=10), local + timedelta(minutes=10)
    form = 'spanning midnight' if start.date() != end.date() else 'within one day'
    ha.service('input_datetime', 'set_datetime', entity_id='input_datetime.domosenso_notices_quiet_from',
               time=start.strftime('%H:%M:00'))
    ha.service('input_datetime', 'set_datetime', entity_id='input_datetime.domosenso_notices_quiet_until',
               time=end.strftime('%H:%M:00'))
    print(f'     quiet window {start:%H:%M}-{end:%H:%M} UTC, {form}')
    ha.service('input_boolean', 'turn_on', entity_id='input_boolean.domosenso_notices_quiet_hours')
    c.until('6 quiet hours: interrupt lowered, alarm kept',
            lambda: (c.hub(EVENT)['attention'], c.hub(ALARM)['attention']),
            lambda v: v == ('glance', 'alarm'), 'event glance, timer alarm')
    ha.service('input_boolean', 'turn_off', entity_id='input_boolean.domosenso_notices_quiet_hours')
    c.until('6 quiet hours off: the interrupt is back', lambda: c.hub(EVENT)['attention'],
            lambda v: v == 'interrupt', 'event interrupt')

    # 10. The daily cap: as many presented as the helper lowers an interrupt to glance. The count is
    # per local date: within three minutes of midnight the block waits for the new date first.
    local = ha_now(ha)
    to_midnight = (datetime.combine(local.date() + timedelta(days=1), datetime.min.time(), local.tzinfo) - local).total_seconds()
    if to_midnight < 180:
        print(f'     waiting {to_midnight + 5:.0f} s for the new local date before the daily cap')
        time.sleep(to_midnight + 5)
    ha.service('input_number', 'set_value', entity_id='input_number.domosenso_notices_interrupts_per_day', value=2)
    for n in (1, 2):
        before = len(c.receipts())
        c.respond(id=EVENT, occurrence=(c.notice(EVENT) or {}).get('occurrence'), response='presented')
        c.receipt_count_after(before)
        if n == 1:
            c.until('10 one presented of two: still interrupt', lambda: c.hub(EVENT)['attention'],
                    lambda v: v == 'interrupt', 'event interrupt', timeout=3)
    c.until('10 two presented of two: interrupt lowered', lambda: (c.hub(EVENT)['attention'], ha.attr(RECEIPTS, 'presented')),
            lambda v: v[0] == 'glance' and v[1]['count'] == 2, 'event glance, presented count 2')
    c.result('10 the alarm is not lowered by the cap', (c.hub(ALARM) or {}).get('attention') == 'alarm',
             'timer alarm', c.hub(ALARM))

    # 5. Each acknowledgement of the alarm reminder lowers it one level: alarm, interrupt, glance. The cap
    # is reached above, which lowers an interrupt to glance, so it is raised for this step.
    ha.service('input_number', 'set_value', entity_id='input_number.domosenso_notices_interrupts_per_day', value=50)
    c.respond(id=ALARM, occurrence=(c.notice(ALARM) or {}).get('occurrence'), response='acknowledge')
    c.until('5 first acknowledge on the alarm reminder', lambda: c.hub(ALARM),
            lambda h: h['attention'] == 'interrupt' and h['acknowledged'] is True and h['hidden'] is False,
            'timer interrupt, acknowledged, shown')
    c.respond(id=ALARM, occurrence=(c.notice(ALARM) or {}).get('occurrence'), response='acknowledge')
    c.until('5 second acknowledge on the alarm reminder', lambda: c.hub(ALARM),
            lambda h: h['attention'] == 'glance' and h['acknowledged'] is True and h['hidden'] is False,
            'timer glance, acknowledged, shown')
    ha.service('input_number', 'set_value', entity_id='input_number.domosenso_notices_interrupts_per_day', value=2)

    # 3. Dismissing a condition hides it.
    c.until('3 before dismiss: the condition is shown', lambda: c.hub(CONDITION),
            lambda h: h['hidden'] is False, 'shown')
    c.respond(id=CONDITION, response='dismiss')
    c.until('3 dismiss hides the condition', lambda: c.hub(CONDITION),
            lambda h: h['hidden'] is True and h['hidden_until'] is None, 'hidden, hidden_until null')
    strikes = ha.attr(RECEIPTS, 'strikes')
    c.respond(id=CONDITION, response='restore')
    c.until('3 restore shows the condition again', lambda: (c.hub(CONDITION), ha.attr(RECEIPTS, 'strikes')),
            lambda v: v[0]['hidden'] is False and v[0]['hidden_until'] is None and v[1] == strikes,
            'shown, strikes unchanged')
    c.respond(id=CONDITION, response='dismiss')
    c.until('3 dismiss again hides the condition', lambda: c.hub(CONDITION),
            lambda h: h['hidden'] is True, 'hidden')

    # 7. Three dismissals of one kind silence it.
    for _ in range(3):
        before = len(c.receipts())
        c.respond(id=STRUCK, response='dismiss')
        c.receipt_count_after(before)
    c.until('7 three dismissals silence the kind', lambda: (c.hub(STRUCK)['attention'], ha.attr(RECEIPTS, 'strikes')),
            lambda v: v[0] == 'silent' and v[1]['demo-sensor.co2_high'] == 3, 'co2_high silent, strikes 3')
    c.result('15 strikes leave a critical notice of the kind alone', (c.hub(CRITICAL) or {}).get('attention') == 'glance',
             'the critical co2_high notice glance', c.hub(CRITICAL))

    # 8. mute sets the kind to silent in the policy sensor.
    # Before its first event the policy sensor has no attributes: no kinds is no override.
    c.until('8 before mute: the question asks for glance', lambda: (ha.attr(POLICY, 'kinds') or {}, c.hub(QUESTION)['attention']),
            lambda v: 'demo-sensor.what_is_this' not in v[0] and v[1] == 'glance', 'no policy for the kind, question glance')
    c.respond(id=QUESTION, response='mute')
    c.until('8 mute silences the kind in the policy', lambda: (ha.attr(POLICY, 'kinds'), c.hub(QUESTION)['attention']),
            lambda v: v[0].get('demo-sensor.what_is_this') == {'attention': 'silent', 'quiet_exempt': None, 'source': 'mute'}
            and v[1] == 'silent',
            "policy {'demo-sensor.what_is_this': {attention: silent, quiet_exempt: None, source: mute}}, question silent")
    # 15. A mute on the critical notice silences its kind, but not the critical notice itself.
    c.respond(id=CRITICAL, response='mute')
    c.until('15 mute leaves a critical notice alone', lambda: (ha.attr(POLICY, 'kinds'), c.hub(CRITICAL)['attention'],
                                                               c.hub(STRUCK)['attention']),
            lambda v: v[0].get('demo-sensor.co2_high', {}).get('source') == 'mute' and v[1:] == ('glance', 'silent'),
            'co2_high muted, the critical notice glance, the warning silent')

    # 3 and 9 across a restart: the receipts, the strikes and the policy survive.
    before = {'receipts': len(c.receipts()), 'strikes': ha.attr(RECEIPTS, 'strikes'), 'kinds': ha.attr(POLICY, 'kinds')}
    restart(ha, c)
    c.until('restart: receipts and policy restored with their attributes',
            lambda: {'receipts': len(c.receipts()), 'strikes': ha.attr(RECEIPTS, 'strikes'), 'kinds': ha.attr(POLICY, 'kinds')},
            lambda v: v == before, f'{before}', timeout=60)
    c.until('3 dismissed condition still hidden after the restart', lambda: c.hub(CONDITION),
            lambda h: h['hidden'] is True, 'hidden', timeout=60)
    c.until('9 silenced kind still silent after the restart', lambda: (c.hub(STRUCK)['attention'], c.hub(CRITICAL)['attention']),
            lambda v: v == ('silent', 'glance'), 'co2_high silent, the critical one glance', timeout=30)

    # 7. The policy script for the kind clears its strikes; attention null clears the mute's override.
    ha.service('script', 'domosenso_notice_set_policy', kind='demo-sensor.co2_high', attention=None)
    c.until('7 set_policy for the kind brings it back',
            lambda: (c.hub(STRUCK)['attention'], ha.attr(RECEIPTS, 'strikes'), ha.attr(POLICY, 'kinds')),
            lambda v: v[0] == 'glance' and v[1]['demo-sensor.co2_high'] == 0 and 'demo-sensor.co2_high' not in v[2],
            'co2_high glance, strikes 0, no override')
    # 15. An explicit override lowers the critical notice too.
    ha.service('script', 'domosenso_notice_set_policy', kind='demo-sensor.co2_high', attention='silent')
    c.until('15 set_policy silences the critical notice', lambda: (c.hub(CRITICAL)['attention'], ha.attr(POLICY, 'kinds')),
            lambda v: v[0] == 'silent' and v[1]['demo-sensor.co2_high'] == {'attention': 'silent', 'quiet_exempt': None},
            'the critical notice silent, the override without source')
    ha.service('script', 'domosenso_notice_set_policy', kind='demo-sensor.co2_high', attention=None)

    # 4. A snooze of one minute hides the suggestion until then; the minute tick brings it back. An
    # event that expires a minute from now leaves the list on a tick, with no state change to wake it.
    ha.fire('demo_notices_set', {'notices': sent + [expiring_notice(ha_now(ha))]})
    c.until('13 before expiry: the expiring event is listed', lambda: [n['id'] for n in c.notices()],
            lambda ids: EXPIRING in ids, f'{EXPIRING} listed')
    until = (ha_now(ha) + timedelta(minutes=1)).replace(microsecond=0)
    c.respond(id=SUGGESTION, response='snooze', until=stamp(until))
    c.until('4 snooze hides the suggestion', lambda: c.hub(SUGGESTION),
            lambda h: h['hidden'] is True and h['hidden_until'] is not None
            and datetime.fromisoformat(h['hidden_until']) == until, f'hidden until {stamp(until)}')
    c.until('4 the suggestion returns after the snooze', lambda: c.hub(SUGGESTION),
            lambda h: h['hidden'] is False and h['hidden_until'] is None, 'shown again', timeout=150)
    c.until('13 an expired notice leaves the list', lambda: [n['id'] for n in c.notices()],
            lambda ids: EXPIRING not in ids and EVENT in ids, f'{EXPIRING} gone, {EVENT} still there', timeout=60)

    # 12. Every notice the hub shows is a valid notice.
    problems = [p for n in c.notices() for p in validate_notice(n, kinds)]
    c.result('12 every notice the hub shows validates', not problems and len(c.notices()) > 0,
             f'{len(c.notices())} notices, no problems', problems)
    return c


# --- the second pass: the demo home's real producers -----------------------------------------------

def demo_subjects() -> tuple[dict, dict]:
    """The demo's first room with a CO2 reading and its first plant in soil with a moisture minimum."""
    rooms = yaml.safe_load((DEMO / 'home.inputs.yaml').read_text())['rooms']
    room = next(r for r in rooms if (r.get('air') or {}).get('co2'))
    plants = yaml.safe_load((DEMO / 'inputs/plants.yaml').read_text())['plants']
    plant = next(p for p in plants if 'min_moisture' in p and (p.get('sensors') or {}).get('moisture'))
    return room, plant


def build_demo_home(work: Path) -> tuple[Path, dict]:
    """Renders the demo home's notices producers and the hub into a temporary home, with the demo's
    integration and its states (demo.json, from examples/demo-home/states.yaml) beside them."""
    home = work / 'home'
    (home / 'domosenso').mkdir(parents=True)
    shutil.copy(DEMO / 'home.inputs.yaml', home / 'domosenso/home.inputs.yaml')
    for cid in DEMO_COMPONENTS:
        shutil.copy(DEMO / f'inputs/{cid}.yaml', home / f'domosenso/{cid}.inputs.yaml')
    # The demo's Ramka reads the dining room's air; the check also gives it the room climate-air judges (this
    # copy only, the demo's file is untouched), so both components look at one reading.
    room = demo_subjects()[0]
    ramka = yaml.safe_load((DEMO / 'inputs/ramka.yaml').read_text())
    ramka['air'] = [{'label': 'Dining', **ramka['air']},
                    {'label': room.get('name') or room['id'], 'room': room['id'], 'co2': room['air']['co2']}]
    ramka.setdefault('status', {})['dishwasher'] = dict(DISH)
    (home / 'domosenso/ramka.inputs.yaml').write_text(yaml.safe_dump(ramka, sort_keys=False, allow_unicode=True))
    watchdog = yaml.safe_load((DEMO / 'inputs/watchdog.yaml').read_text())
    watchdog['watch'] = [{'entity': WATCHED, 'ok': 'on', 'after': 1, 'label': 'The check receiver is not scanning'}]
    (home / 'domosenso/watchdog.inputs.yaml').write_text(yaml.safe_dump(watchdog))
    (home / 'domosenso.yaml').write_text(yaml.safe_dump({
        'catalog': str(ROOT), 'config_dir': 'config', 'esphome_dir': 'esphome', 'targets': {},
        'home_inputs': 'domosenso/home.inputs.yaml',
        'components': {cid: {'inputs': f'domosenso/{cid}.inputs.yaml', 'langs': ['en']} for cid in DEMO_COMPONENTS}}))
    config = home / 'config'
    (config / 'packages').mkdir(parents=True)
    (config / 'configuration.yaml').write_text(DEMO_CONFIG)
    (config / 'packages/check_started.yaml').write_text(STARTED_SENSOR)
    (config / 'www/ramka').mkdir(parents=True)  # the Ramka's photo folder (photo_dir), empty
    shutil.copytree(DEMO / 'custom_components/domosenso_demo', config / 'custom_components/domosenso_demo',
                    ignore=shutil.ignore_patterns('__pycache__'))
    # The demo's baseline, without the plants: here the plant integration the plants package configures
    # owns them. The CO2 reading starts above the poor limit's default (1200 ppm), the soil moist.
    room, plant = demo_subjects()
    baseline = yaml.safe_load((DEMO / 'states.yaml').read_text())
    states = {k: v for k, v in baseline['states'].items() if not k.startswith('plant.')}
    attributes = {k: v for k, v in baseline['attributes'].items() if not k.startswith('plant.')}
    states[room['air']['co2']] = HIGH_CO2
    attributes[room['air']['co2']] = {'unit_of_measurement': 'ppm', 'device_class': 'carbon_dioxide'}
    states.update({DISH['entity']: 'in_use', DISH['claimable']: 'off', DISH['cycles']: 3, DISH['rinse_aid']: 'off'})
    states[plant['sensors']['moisture']] = MOIST
    attributes[plant['sensors']['moisture']] = {'unit_of_measurement': '%', 'device_class': 'moisture'}
    states[LOW_BATTERY] = 9
    attributes[LOW_BATTERY] = {'unit_of_measurement': '%', 'device_class': 'battery', 'friendly_name': 'Check battery'}
    states[OLD_READING] = 21.4
    attributes[OLD_READING] = {'unit_of_measurement': '°C', 'device_class': 'temperature', 'state_class': 'measurement',
                               'observed_at': (datetime.now(timezone.utc) - timedelta(hours=10)).isoformat()}
    weather = yaml.safe_load((DEMO / 'inputs/weather.yaml').read_text())['weather']
    scenes = {name: {'states': {}, 'attributes': {weather: {'wind_speed': speed}}} for name, speed in WIND_SCENES.items()}
    (config / 'demo.json').write_text(json.dumps({'baseline': {'states': states, 'attributes': attributes}, 'scenes': scenes}))
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = cli.main(['--home', str(home), 'render', '--catalog-dev', str(ROOT), *DEMO_COMPONENTS])
    if code:
        raise Failure(f'domosenso render exited {code}:\n{out.getvalue()}')
    for needed in ('packages/notices.yaml', 'packages/climate_air.yaml', 'packages/plants.yaml', 'packages/weather.yaml',
                   'packages/ramka.yaml', 'packages/watchdog.yaml', 'packages/domosenso_notice_kinds.yaml',
                   'www/domosenso/notices/kinds.json'):
        if not (config / needed).is_file():
            raise Failure(f'render left no {needed}')
    return config, json.loads((config / 'www/domosenso/notices/kinds.json').read_text())['kinds']


def produced(ha: HA, producer: str) -> list:
    found = ha.attr(producer, 'notices')
    return found if isinstance(found, list) else []


def produced_one(ha: HA, producer: str, nid: str):
    return next((n for n in produced(ha, producer) if n.get('id') == nid), None)


def log_lines(config: Path) -> list[str]:
    # Home Assistant moves the log of the run before a restart to home-assistant.log.1.
    return [line for log in ('home-assistant.log.1', 'home-assistant.log') if (config / log).is_file()
            for line in (config / log).read_text().splitlines()]


def producer_log_lines(config: Path) -> list[str]:
    """Errors that name a producer or one of its kinds, and warnings that name one or a template at all:
    a template that failed to render."""
    names = [p.split('.', 1)[1] for p in PRODUCERS] + KINDS
    return [line for line in log_lines(config) if (' ERROR ' in line and any(name in line for name in names))
            or (' WARNING ' in line and ('Template' in line or any(name in line for name in names)))]


def seed_plan(config: Path) -> tuple[list, str]:
    """The ids the rendered climate-air seed tracks, and the first helper it seeds."""
    package = yaml.safe_load((config / 'packages/climate_air.yaml').read_text())
    seed = next(a for a in package['automation'] if a['id'] == 'climate_air_thresholds_seed')
    first = next(a for a in seed['actions'] if 'if' in a)
    return seed['actions'][0]['variables']['ids'], first['then'][0]['target']['entity_id']


def demo_cases(ha: HA, kinds: dict, config: Path) -> Check:
    c = Check(ha)
    room, plant = demo_subjects()
    co2 = room['air']['co2']
    co2_id = f"climate-air.co2_high/room:{room['id']}"
    moisture, plant_key = plant['sensors']['moisture'], plant['entity'].split('.', 1)[1]
    dry_id = f'plants.dry/plant:{plant_key}'
    battery_id, silent_id = f'watchdog.battery_low/device:{LOW_BATTERY}', f'watchdog.silent/device:{OLD_READING}'
    watched_id = f'watchdog.watched/device:{WATCHED}'
    attention, air_key = ATTENTION, f"air_{room['id']}"

    def air_item():
        return next((i for i in ha.attr(attention, 'items') or [] if i.get('key') == air_key), None)

    def set_state(entity, value, **attributes):
        ha.call(f'/api/states/{entity}', {'state': str(value), 'attributes': attributes})

    def valid(producer, nid):
        found = produced_one(ha, producer, nid)
        return validate_notice(found, kinds) if found else [f'{nid} not in {producer}']

    def scene(name):
        ha.service('domosenso_demo', 'scenario', scene=name)

    # The producers start: a number of notices and a list, no template error in the log.
    c.until(f'P0 the {len(PRODUCERS)} producers evaluate at start',
            lambda: {p: ((ha.get(p) or {}).get('state'), type(ha.attr(p, 'notices')).__name__) for p in PRODUCERS},
            lambda v: all(state not in (None, 'unknown', 'unavailable') and state.isdigit() and kind == 'list'
                          for state, kind in v.values()), 'each a count and a notices list', timeout=90)
    c.result('P0 no producer template error in the log at start', not producer_log_lines(config), 'none',
             producer_log_lines(config)[:10])
    c.until('P0 the thresholds are seeded', lambda: (ha.get(POOR)['state'], ha.get('input_boolean.weather_wind_seeded')['state']),
            lambda v: float(v[0]) == 1200 and v[1] == 'on', 'co2 poor 1200, wind seeded', timeout=60)
    c.until(f'P0 the hub reads the {len(PRODUCERS)} producers', lambda: ha.attr(HUB, 'dropped'),
            lambda d: d == [], 'dropped empty', timeout=60)
    c.until(f'P0 the index names the {len(KINDS)} kinds of {len(PRODUCERS)} producers',
            lambda: (sorted((ha.attr(KIND_INDEX, 'kinds') or {})), sorted(ha.attr(KIND_INDEX, 'producers') or [])),
            lambda v: v == (KINDS, sorted(PRODUCERS)), f'{len(KINDS)} kinds, producers {sorted(PRODUCERS)}', timeout=60)
    c.result('P0 the hub carries the index (its count) and kinds.json lists the same seven kinds',
             str(ha.attr(HUB, 'kinds_index')) == str(len(KINDS)) and sorted(kinds) == KINDS, f'kinds_index {len(KINDS)}, same kinds',
             (ha.attr(HUB, 'kinds_index'), sorted(kinds)))
    c.until('P0 the Ramka producer is its own: component ramka, a list', lambda: (ha.attr(RAMKA, 'component'), ha.attr(RAMKA, 'notices')),
            lambda v: v == ('ramka', []), "component ramka, notices []", timeout=60)

    # The watchdog's full pass at start: the low battery and the old reading.
    c.until('K1 the start pass gives battery_low and silent', lambda: sorted(n.get('id') for n in produced(ha, WATCHDOG)),
            lambda ids: battery_id in ids and silent_id in ids, f'{battery_id} and {silent_id}', timeout=60)
    c.result('K2 the battery_low notice validates against its kind', not valid(WATCHDOG, battery_id), 'no problems',
             valid(WATCHDOG, battery_id))
    c.result('K2 the silent notice validates against its kind', not valid(WATCHDOG, silent_id), 'no problems',
             valid(WATCHDOG, silent_id))
    vars_ = ((produced_one(ha, WATCHDOG, battery_id) or {}).get('text') or {}).get('vars') or {}
    c.result('K3 battery_low says 9 % under 15 %', (vars_.get('value'), vars_.get('limit')) == (9, 15), '(9, 15)',
             (vars_.get('value'), vars_.get('limit')))
    c.until('K4 the hub lists both at glance', lambda: (c.hub(battery_id), c.hub(silent_id)),
            lambda v: all(h['attention'] == 'glance' and h['hidden'] is False for h in v), 'glance, shown')
    battery_since = (produced_one(ha, WATCHDOG, battery_id) or {}).get('since')

    # climate-air's seeded list lives in a sensor; a home seeded under 0.3.x (only the input_text) is
    # not seeded again. The sensor is given one id no render knows, which the seed prunes: it then
    # contributes nothing, as a sensor without a list. The input_text is emptied afterwards, so the
    # restart and the reloads below rest on the sensor.
    ids, comfort = seed_plan(config)
    seeded = lambda: ((ha.get(SEEDED) or {}).get('state'), ha.attr(SEEDED, 'ids'))
    c.until('S1 the seed hands its ids to sensor.climate_air_seeded', seeded,
            lambda v: v == (str(len(ids)), ids), f'{len(ids)}, {ids}', timeout=60)
    ha.fire('climate_air_seeded', {'ids': ['gone_room']})
    c.until('S2 the sensor holds only an id no render knows', seeded, lambda v: v == ('1', ['gone_room']),
            "1, ['gone_room']")
    ha.service('input_text', 'set_value', entity_id=LEGACY, value=','.join(ids))
    ha.service('input_number', 'set_value', entity_id=comfort, value=BY_HAND)
    ha.fire('automation_reloaded', {})
    c.until('S3 with the 0.3.x list only, the seed keeps a value set by hand and refills the sensor',
            lambda: (float(ha.get(comfort)['state']), seeded()), lambda v: v == (BY_HAND, (str(len(ids)), ids)),
            f'{comfort} {BY_HAND}, the sensor {len(ids)} ids')
    ha.service('input_text', 'set_value', entity_id=LEGACY, value='')
    c.until('S3 the 0.3.x list emptied', lambda: (ha.get(LEGACY) or {}).get('state'), lambda v: v == '', "''")

    # climate-air.co2_high: CO2 under, then above the poor helper.
    set_state(co2, LOW_CO2, unit_of_measurement='ppm', device_class='carbon_dioxide')
    c.until('C1 CO2 under the poor limit: no climate notice', lambda: produced(ha, CLIMATE), lambda v: v == [], 'no notices')
    set_state(co2, HIGH_CO2, unit_of_measurement='ppm', device_class='carbon_dioxide')
    c.until('C1 CO2 above the poor limit: one co2_high notice', lambda: [n.get('id') for n in produced(ha, CLIMATE)],
            lambda ids: ids == [co2_id], f'[{co2_id}]')
    # The Ramka's own attention sensor shows the same reading (both limits at their default, 1200 ppm).
    c.until('C1b the Ramka attention sensor has the air item for the same room', air_item,
            lambda i: i and i.get('vars', {}).get('value') == HIGH_CO2 and i.get('page') == 'air',
            f'{air_key} with the value {HIGH_CO2}', timeout=60)
    c.result('C1b both limits at their default: the Ramka high limit and the climate-air poor limit',
             float(ha.get(AIR_HIGH)['state']) == 1200 and float(ha.get(POOR)['state']) == 1200,
             'ramka co2 high 1200, climate-air poor 1200',
             (ha.get(AIR_HIGH), ha.get(POOR)))
    c.result('C2 the co2_high notice validates against its kind', not valid(CLIMATE, co2_id), 'no problems', valid(CLIMATE, co2_id))
    since = (produced_one(ha, CLIMATE, co2_id) or {}).get('since')
    c.until('C3 the hub lists it at glance, nothing dropped', lambda: (c.hub(co2_id), ha.attr(HUB, 'dropped')),
            lambda v: v[0]['attention'] == 'glance' and v[0]['hidden'] is False and v[1] == [], 'hub attention glance, dropped []')

    # since survives a restart (the reading is the demo's baseline, above the limit, before the start).
    # The watched entity has been missing since the first evaluation; past its minute, the start pass after
    # the restart reads that time back from the memory and reports it.
    missing = ((ha.attr(WATCHDOG, 'memory') or {}).get('held') or {}).get(f'watchdog.watched/{WATCHED}')
    c.result('K5 the missing watched entity is remembered', isinstance(missing, str), 'a time', missing)
    if isinstance(missing, str):
        wait = 65 - (ha_now(ha) - datetime.fromisoformat(missing)).total_seconds()
        if wait > 0:
            time.sleep(wait)
    restart(ha, c)
    c.until('C4 after the restart the notice keeps its since',
            lambda: ((produced_one(ha, CLIMATE, co2_id) or {}).get('since'), (c.notice(co2_id) or {}).get('since')),
            lambda v: since is not None and v == (since, since), f'since {since} in the producer and the hub', timeout=60)

    c.until('K6 after the restart the watched entity is reported', lambda: [n.get('id') for n in produced(ha, WATCHDOG)],
            lambda ids: watched_id in ids, watched_id, timeout=60)
    c.result('K6 the watched notice validates against its kind', not valid(WATCHDOG, watched_id), 'no problems',
             valid(WATCHDOG, watched_id))
    c.result('K7 battery_low keeps its since over the restart',
             (produced_one(ha, WATCHDOG, battery_id) or {}).get('since') == battery_since, battery_since,
             (produced_one(ha, WATCHDOG, battery_id) or {}).get('since'))
    c.until('K8 the hub lists the watched notice', lambda: c.hub(watched_id),
            lambda h: h['attention'] == 'glance' and h['hidden'] is False, 'glance, shown')
    run_at = lambda: ha.attr('automation.climate_air_thresholds_seed', 'last_triggered')
    c.until('S4 after the restart the seed ran again, the ids restored, the value set by hand kept',
            lambda: (run_at() is not None and datetime.fromisoformat(run_at()) >= datetime.fromisoformat(started(ha)),
                     seeded(), float(ha.get(comfort)['state'])),
            lambda v: v == (True, (str(len(ids)), ids), BY_HAND), f'ran, {len(ids)} ids, {comfort} {BY_HAND}', timeout=60)
    # A template reload re-creates the sensor; the automation reload that follows runs the seed again.
    before = run_at()
    ha.service('template', 'reload')
    ha.service('automation', 'reload')
    c.until('S5 after template.reload and automation.reload the seed ran, the ids and the value set by hand kept',
            lambda: (run_at() not in (None, before), seeded(), float(ha.get(comfort)['state'])),
            lambda v: v == (True, (str(len(ids)), ids), BY_HAND), f'ran, {len(ids)} ids, {comfort} {BY_HAND}', timeout=60)

    # dismiss hides it; raising the helper above the reading removes it.
    c.respond(id=co2_id, response='dismiss')
    c.until('C5 dismiss hides the co2_high notice', lambda: c.hub(co2_id), lambda h: h['hidden'] is True, 'hidden')
    ha.service('input_number', 'set_value', entity_id=POOR, value=HIGH_CO2 + 50)
    c.until('C6 the poor limit above the reading removes it',
            lambda: ([n.get('id') for n in produced(ha, CLIMATE)], [n['id'] for n in c.notices()]),
            lambda v: v[0] == [] and co2_id not in v[1], 'gone from the producer and the hub')

    # plants.dry: the soil under the plant's minimum.
    set_state(moisture, DRY, unit_of_measurement='%', device_class='moisture')
    c.until('D1 moisture under the minimum: plants.dry', lambda: [n.get('id') for n in produced(ha, PLANTS)],
            lambda ids: ids == [dry_id], f'[{dry_id}]')
    c.result('D2 the plants.dry notice validates against its kind', not valid(PLANTS, dry_id), 'no problems', valid(PLANTS, dry_id))
    c.until('D3 the hub lists plants.dry at glance', lambda: c.hub(dry_id),
            lambda h: h['attention'] == 'glance' and h['hidden'] is False, 'glance, shown')

    # weather.wind: a gale, then held after the level leaves it. The level falls one step per 15 minutes,
    # so it leaves gale through no reading (unavailable), after which it is judged anew: calm.
    scene('check_gale')
    c.until('W1 a gale: the wind level', lambda: ha.get(WIND_LEVEL)['state'], lambda v: v == 'gale', 'gale', timeout=60)
    c.until('W1 a gale gives weather.wind', lambda: [(n.get('id'), n.get('because')) for n in produced(ha, WEATHER)],
            lambda v: v == [(WIND, ['gale'])], f"[({WIND}, ['gale'])]")
    c.result('W2 the weather.wind notice validates against its kind', not valid(WEATHER, WIND), 'no problems', valid(WEATHER, WIND))
    wind_since = (produced_one(ha, WEATHER, WIND) or {}).get('since')
    c.until('W3 the hub lists weather.wind at glance', lambda: c.hub(WIND),
            lambda h: h['attention'] == 'glance' and h['hidden'] is False, 'glance, shown')
    scene('check_no_wind')
    c.until('W4 no wind reading: the level is unavailable', lambda: ha.get(WIND_LEVEL)['state'],
            lambda v: v == 'unavailable', 'unavailable', timeout=60)
    scene('check_calm')
    c.until('W4 then a calm: the level is calm', lambda: ha.get(WIND_LEVEL)['state'], lambda v: v == 'calm', 'calm', timeout=60)
    c.until('W5 after the gale the notice is held',
            lambda: ((produced_one(ha, WEATHER, WIND) or {}).get('since'), sorted(ha.attr(WEATHER, 'held') or {}),
                     WIND in [n['id'] for n in c.notices()]),
            lambda v: wind_since is not None and v == (wind_since, [WIND], True), f'since {wind_since} kept, held [{WIND}], listed by the hub')

    # The Ramka's producer is a real one here (ng on). The tablet is charging and the dishwasher is running:
    # no notice, and the hub reads it all the same. Then the dishwasher finishes with its rinse aid low (its
    # rule has no delay), raising ramka.dishwasher_rinse_aid through the hub; ending the cause removes it.
    c.until('R1 the Ramka producer is read by the hub with no notice: the tablet is charging',
            lambda: (ha.attr(RAMKA, 'component'), ha.attr(RAMKA, 'notices'), ha.attr(HUB, 'dropped'),
                     [n['id'] for n in c.notices() if n.get('id', '').startswith('ramka.')]),
            lambda v: v == ('ramka', [], [], []), 'component ramka, notices [], nothing dropped, no ramka notice in the hub')
    set_state(DISH['entity'], 'program_ended')
    set_state(DISH['rinse_aid'], 'on')
    c.until('R2 the dishwasher finished with its rinse aid low: ramka.dishwasher_rinse_aid',
            lambda: [n.get('id') for n in produced(ha, RAMKA)], lambda ids: ids == [DISH_ID], f'[{DISH_ID}]')
    c.result('R3 the ramka notice validates against its kind', not valid(RAMKA, DISH_ID), 'no problems', valid(RAMKA, DISH_ID))
    c.until('R4 the hub lists it at glance, nothing dropped', lambda: (c.hub(DISH_ID), ha.attr(HUB, 'dropped')),
            lambda v: v[0] is not None and v[0]['attention'] == 'glance' and v[0]['hidden'] is False and v[1] == [],
            'hub attention glance, shown, dropped []')
    set_state(DISH['rinse_aid'], 'off')
    c.until('R5 the cause ends: the notice leaves the producer and the hub',
            lambda: ([n.get('id') for n in produced(ha, RAMKA)], DISH_ID in [n['id'] for n in c.notices()]),
            lambda v: v == ([], False), 'gone from both')

    # Every notice the hub shows is valid; every producer is read.
    problems = [p for n in c.notices() for p in validate_notice(n, kinds)]
    c.result('V every notice the hub shows validates', not problems and len(c.notices()) > 0,
             f'{len(c.notices())} notices, no problems', problems)
    c.result('V nothing dropped', ha.attr(HUB, 'dropped') == [], 'dropped []', ha.attr(HUB, 'dropped'))
    return c


def run_pass(title: str, build, run_cases, show: list[str]) -> tuple[bool, int, int]:
    """One container: build the home, start Home Assistant, run the cases, check the log, remove it.
    Returns (failed, failures, assertions)."""
    print(f'== {title}')
    work = Path(tempfile.mkdtemp(prefix='notices-hub-'))
    port, name = free_port(), f'notices-hub-check-{secrets.token_hex(6)}'
    try:
        config, kinds = build(work)
        subprocess.run(['docker', 'run', '-d', '--pull=never', '--name', name,
                        '--user', f'{os.getuid()}:{os.getgid()}', '-p', f'127.0.0.1:{port}:8123',
                        '-v', f'{config}:/config', '--entrypoint', 'sh', IMAGE, '-c', RUN], check=True, capture_output=True)
    except (Failure, OSError, subprocess.CalledProcessError) as exc:
        subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
        shutil.rmtree(work, ignore_errors=True)
        print(f'FAIL {exc}')
        return True, 1, 1
    ha, check = HA(f'http://127.0.0.1:{port}'), None
    try:
        ha.wait_ready()
        ha.onboard()
        wait_running(ha, 'after onboarding')
        check = run_cases(ha, kinds, config)
        errors = [line for line in log_lines(config) if ' ERROR ' in line]
        check.result('no errors in the Home Assistant log', not errors, 'none', errors[:10])
    except Exception as exc:  # any failure, a bug of this check included, is a FAIL line, not a traceback
        print(f'FAIL {type(exc).__name__}: {exc}')
        check = None
    finally:
        failed = check is None or bool(check.failures)
        try:
            if failed:
                for entity in show:
                    print(f'  {entity}: {ha.get(entity)}')
                log = subprocess.run(['docker', 'logs', name], capture_output=True, text=True)
                (work / 'ha.log').write_text(log.stdout + log.stderr)
                print(f'log: {work / "ha.log"}')
        finally:
            subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
    if not failed:
        shutil.rmtree(work, ignore_errors=True)
    return failed, len(check.failures) if check else 1, check.count if check else 1


def main():
    if subprocess.run(['docker', 'image', 'inspect', IMAGE], capture_output=True).returncode:
        print(f'FAIL image {IMAGE} is not present (docker pull it first)')
        return 1
    results = [
        run_pass('pass 1: the hub with a stub producer', build_home, lambda ha, kinds, config: cases(ha, kinds),
                 [HUB, RECEIPTS, POLICY, 'sensor.demo_sensor_notices']),
        run_pass("pass 2: the demo home's producers", build_demo_home, demo_cases,
                 [HUB, *PRODUCERS, ATTENTION, WIND_LEVEL, POOR, LOW_BATTERY, OLD_READING, SEEDED, LEGACY]),
    ]
    failures, count = sum(r[1] for r in results), sum(r[2] for r in results)
    if any(r[0] for r in results):
        print(f'FAIL {failures} of {count} assertions')
        return 1
    print(f'ok   all {count} assertions')
    return 0


if __name__ == '__main__':
    sys.exit(main())
