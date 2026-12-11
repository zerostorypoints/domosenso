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
any failure. Talks to no other Home Assistant and always removes its container.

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
IMAGE = 'homeassistant/home-assistant:2026.9.2'  # the image of tools/lights-presence-check.py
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
    critical notice of the condition's kind, an alarm reminder and one of a kind the index does not have."""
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
            lambda n: n == len(sent) - 1, f'{len(sent) - 1} notices (all but the unknown kind)')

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

    # 5. Acknowledging the alarm reminder lowers it to glance.
    c.respond(id=ALARM, occurrence=(c.notice(ALARM) or {}).get('occurrence'), response='acknowledge')
    c.until('5 acknowledge on the alarm reminder', lambda: c.hub(ALARM),
            lambda h: h['attention'] == 'glance' and h['acknowledged'] is True and h['hidden'] is False,
            'timer glance, acknowledged, shown')

    # 3. Dismissing a condition hides it.
    c.until('3 before dismiss: the condition is shown', lambda: c.hub(CONDITION),
            lambda h: h['hidden'] is False, 'shown')
    c.respond(id=CONDITION, response='dismiss')
    c.until('3 dismiss hides the condition', lambda: c.hub(CONDITION),
            lambda h: h['hidden'] is True and h['hidden_until'] is None, 'hidden, hidden_until null')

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


def main():
    if subprocess.run(['docker', 'image', 'inspect', IMAGE], capture_output=True).returncode:
        print(f'FAIL image {IMAGE} is not present (docker pull it first)')
        return 1
    work = Path(tempfile.mkdtemp(prefix='notices-hub-'))
    port, name = free_port(), f'notices-hub-check-{secrets.token_hex(6)}'
    try:
        config, kinds = build_home(work)
        subprocess.run(['docker', 'run', '-d', '--pull=never', '--name', name,
                        '--user', f'{os.getuid()}:{os.getgid()}', '-p', f'127.0.0.1:{port}:8123',
                        '-v', f'{config}:/config', '--entrypoint', 'sh', IMAGE, '-c', RUN], check=True, capture_output=True)
    except (Failure, OSError, subprocess.CalledProcessError) as exc:
        subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
        shutil.rmtree(work, ignore_errors=True)
        print(f'FAIL {exc}')
        return 1
    ha, check = HA(f'http://127.0.0.1:{port}'), None
    try:
        ha.wait_ready()
        ha.onboard()
        wait_running(ha, 'after onboarding')
        check = cases(ha, kinds)
        # Home Assistant moves the log of the run before the restart to home-assistant.log.1.
        errors = [line for log in ('home-assistant.log.1', 'home-assistant.log') if (config / log).is_file()
                  for line in (config / log).read_text().splitlines() if ' ERROR ' in line]
        check.result('no errors in the Home Assistant log', not errors, 'none', errors[:10])
    except Exception as exc:  # any failure, a bug of this check included, is a FAIL line, not a traceback
        print(f'FAIL {type(exc).__name__}: {exc}')
        check = None
    finally:
        failed = check is None or bool(check.failures)
        try:
            if failed:
                for entity in (HUB, RECEIPTS, POLICY, 'sensor.demo_sensor_notices'):
                    print(f'  {entity}: {ha.get(entity)}')
                log = subprocess.run(['docker', 'logs', name], capture_output=True, text=True)
                (work / 'ha.log').write_text(log.stdout + log.stderr)
                print(f'log: {work / "ha.log"}')
        finally:
            subprocess.run(['docker', 'rm', '-f', name], capture_output=True)
    if failed:
        print(f'FAIL {len(check.failures) if check else "?"} of {check.count if check else "?"} assertions')
        return 1
    shutil.rmtree(work, ignore_errors=True)
    print(f'ok   all {check.count} assertions')
    return 0


if __name__ == '__main__':
    sys.exit(main())
