"""Run the real check dispatcher with fake external commands, without recursive pytest."""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def checks(tmp_path):
    tools = tmp_path / 'tools'
    tools.mkdir()
    shutil.copyfile(ROOT / 'tools/ci_scope.py', tools / 'ci_scope.py')
    shutil.copyfile(ROOT / 'tools/check-all.sh', tools / 'check-all.sh')
    (tools / 'catalog_check.py').touch()
    (tools / 'dev_home').mkdir()
    (tools / 'dev_home/runtime.py').write_text("IMAGE = 'homeassistant/home-assistant:1.0'\n")
    component = tmp_path / 'components/radio'
    (component / 'templates').mkdir(parents=True)
    (component / 'esphome').mkdir()
    (component / 'component.yaml').write_text('id: radio\n')
    commands = tmp_path / 'bin'
    commands.mkdir()
    trace = tmp_path / 'calls'
    for name in ('uv', 'npm', 'node'):
        script = commands / name
        script.write_text('#!/bin/sh\necho "$*" >> "$CHECK_TRACE"\n'
                          'case "$*" in *"$CHECK_FAIL"*) [ -z "$CHECK_FAIL" ] || exit 1;; esac\nexit 0\n')
        script.chmod(0o755)
    docker = commands / 'docker'  # an image is present only when CHECK_IMAGE is set
    docker.write_text('#!/bin/sh\necho "docker $*" >> "$CHECK_TRACE"\n'
                      'case "$1 $2" in "image inspect") [ -n "$CHECK_IMAGE" ];; *) exit 0;; esac\n')
    docker.chmod(0o755)
    for name in ('ha-check.sh', 'esphome-check.sh', 'check-ramka-startup.sh', 'ble-reception-check.sh',
                 'recorder-check.sh'):
        script = tools / name
        script.write_text(f'#!/bin/sh\necho "{name} $*" >> "$CHECK_TRACE"\n')
        script.chmod(0o755)
    env = {**os.environ, 'GITHUB_ACTIONS': '', 'CHECK_FAIL_FAST': '', 'PATH': f'{commands}:{os.environ["PATH"]}', 'CHECK_TRACE': str(trace), 'CHECK_FAIL': '', 'CHECK_IMAGE': ''}
    def run(*args, fail='', **extra):
        result = subprocess.run(['bash', 'tools/check-all.sh', *args], cwd=tmp_path,
                                env={**env, 'CHECK_FAIL': fail, **extra}, capture_output=True, text=True)
        calls = trace.read_text() if trace.exists() else ''
        return result, calls
    return run


def test_local_runs_fast_checks_and_explicitly_reports_partial(checks):
    result, calls = checks('--local')
    assert result.returncode == 0
    assert 'pytest -q' in calls and 'catalog_check.py --strict' in calls
    assert 'ha-check.sh' not in calls and 'esphome-check.sh' not in calls
    assert 'check-ramka-startup.sh' not in calls
    assert 'ble-reception-check.sh' not in calls
    assert 'recorder-check.sh' not in calls
    assert 'dev_home/ci.py' not in calls
    assert result.stdout.rstrip().endswith('partial checks passed (HA/ESPHome not run)')
    assert 'all checks passed' not in result.stdout


def test_default_keeps_catalog_gate_without_duplicate_demo(checks):
    result, calls = checks()
    assert result.returncode == 0
    assert 'ha-check.sh radio' in calls and 'esphome-check.sh radio' in calls
    assert 'dev_home/ci.py' not in calls
    assert 'home-staging-check.py' in calls
    assert 'check-ramka-startup.sh' in calls
    assert 'ble-reception-check.sh' in calls
    assert 'recorder-check.sh' in calls
    assert 'skip demo acceptance (opt-in: run-demo PR label or explicit local demo command)' in result.stdout
    assert result.stdout.rstrip().endswith('all checks passed')


def test_local_failure_never_reports_pass(checks):
    result, _ = checks('--local', fail='pytest')
    assert result.returncode == 1
    assert 'failed: pytest' in result.stdout
    assert 'checks passed' not in result.stdout


def test_unknown_flag_is_not_silently_ignored(checks):
    result, calls = checks('--skip-everything')
    assert result.returncode == 2
    assert calls == ''


def test_home_staging_failure_still_blocks_full_pass(checks):
    result, _ = checks(fail='home-staging-check.py')
    assert result.returncode == 1
    assert 'failed: home staging runtime' in result.stdout
    assert 'all checks passed' not in result.stdout


def test_parallel_checks_report_in_order_as_whole_blocks(checks):
    result, calls = checks()
    assert result.returncode == 0
    assert 'pytest -q -n auto' in calls
    labels = ['home staging runtime', 'Ramka startup screen runtime', 'ha-check radio', 'esphome-check radio',
              'ha-check ramka (pages left out)', 'ha-check ramka (plants discover)']
    blocks = [result.stdout.index(f'==> {label}\n') for label in labels]
    assert blocks == sorted(blocks)
    for label in labels:
        assert f'started {label}\n' in result.stdout and f'ok   {label}\n' in result.stdout


def test_a_failed_parallel_check_blocks_the_pass(checks, tmp_path):
    (tmp_path / 'tools/esphome-check.sh').write_text('#!/bin/sh\necho "no network" ; exit 1\n')
    result, _ = checks()
    assert result.returncode == 1
    block = result.stdout.split('==> esphome-check radio\n', 1)[1]
    assert block.startswith('no network\nFAIL esphome-check radio\n')
    assert 'failed: esphome-check radio' in result.stdout


def test_screen_startup_runtime_failure_blocks_full_pass(checks, tmp_path):
    (tmp_path / 'tools/check-ramka-startup.sh').write_text('#!/bin/sh\necho "fixture startup failed"; exit 1\n')
    result, _ = checks()
    assert result.returncode == 1
    assert 'fixture startup failed\nFAIL Ramka startup screen runtime' in result.stdout
    assert 'failed: Ramka startup screen runtime' in result.stdout
    assert 'all checks passed' not in result.stdout


def test_check_jobs_limits_how_many_run_at_once(checks, tmp_path):
    # Each fake check records how many were running when it started.
    (tmp_path / 'running').mkdir()
    for name in ('ha-check.sh', 'esphome-check.sh'):
        (tmp_path / 'tools' / name).write_text(
            '#!/bin/sh\nmkdir running/$$; ls running | wc -l >> "$CHECK_TRACE.peak"; sleep 0.3; rmdir running/$$\n')
    result, _ = checks(CHECK_JOBS='2')
    assert result.returncode == 0
    peaks = [int(n) for n in (tmp_path / 'calls.peak').read_text().split()]
    # One per check started: the fake catalog's one ha-check and one esphome-check component, plus
    # check-all.sh's fixed scenarios (the Ramka's, Pocket's Wi-Fi survey); never more than two at once.
    fixed = sum(1 for line in (ROOT / "tools/check-all.sh").read_text().splitlines()
                if line.startswith("background ") and "INPUTS=" in line and "tools/ha-check.sh " in line)
    scenarios = 2 + fixed
    assert len(peaks) == scenarios and max(peaks) <= 2


def test_the_image_is_pulled_before_home_staging_starts(checks):
    result, calls = checks()
    assert result.returncode == 0
    pull = calls.index('docker pull -q homeassistant/home-assistant:1.0')
    assert pull < calls.index('home-staging-check.py')
    _, calls = checks(CHECK_IMAGE='present')
    assert calls.count('docker pull') == 1  # the first run's only


@pytest.mark.parametrize("component", ["plants", "lights", "ramka"])
def test_scoped_runtime_preserves_dependencies_and_reports_partial(checks, component, tmp_path):
    for name in ("plants", "lights", "ramka"):
        root = tmp_path / "components" / name
        (root / "templates").mkdir(parents=True)
        (root / "component.yaml").write_text(f"id: {name}\n")
    r, calls = checks(CHECK_COMPONENT=component)
    assert r.returncode == 0
    assert "partial checks passed" in r.stdout and "all checks passed" not in r.stdout
    assert "home-staging-check.py" in calls and "recorder-check.sh" in calls
    assert "ha-check.sh radio" not in calls and "esphome-check.sh radio" not in calls
    assert f"started ha-check {component}\n" in r.stdout
    assert "ha-check.sh ramka" in calls
    assert ("notices-hub-check.py" in calls) == (component in ("plants", "ramka"))
    assert ("lights-presence-check.py" in calls) == (component == "lights")
    assert ("ha-check.sh plants" in calls) == (component in ("plants", "ramka"))
    assert ("check-ramka-startup.sh" in calls) == (component == "ramka")
    assert "elapsed" in r.stdout


def test_ci_failed_prerequisite_prevents_new_runtime_checks(checks):
    r, calls = checks(CHECK_FAIL_FAST="1", fail="pytest")
    assert r.returncode == 1 and "FAIL pytest" in r.stdout
    assert "home-staging-check.py" not in calls and "npm" not in calls
    assert "checks passed" not in r.stdout


def test_actions_full_catalog_cannot_pass_without_browser_checks(checks):
    r, _ = checks(GITHUB_ACTIONS="true")
    assert r.returncode == 1
    assert "Chrome" in r.stdout and "all checks passed" not in r.stdout


def test_browser_joins_bounded_pool_and_failure_blocks_proof(checks, tmp_path):
    (tmp_path / "tools/ramka_ng_browser_check.mjs").touch()
    node = tmp_path / "bin/node"
    node.write_text("#!/bin/sh\nexit 1\n")
    node.chmod(0o755)
    r, _ = checks(CHROME_BIN="chrome", CHECK_JOBS="2")
    assert "started ramka ng browser check" in r.stdout
    assert r.returncode == 1 and "failed: ramka ng browser check" in r.stdout
    assert "all checks passed" not in r.stdout


@pytest.mark.parametrize("jobs", ["0", "-1", "many", "9" * 25])
def test_invalid_concurrency_is_rejected_before_checks(checks, jobs):
    result, calls = checks("--local", CHECK_JOBS=jobs)
    assert result.returncode == 2 and "CHECK_JOBS" in result.stderr
    assert not calls


@pytest.mark.parametrize("part,other", [("catalog", "containers"), ("containers", "catalog")])
def test_a_ci_part_runs_only_in_its_job_and_never_certifies_a_pass(checks, part, other):
    assert checks(f"--ci-{part}")[0].returncode == 2
    assert checks(f"--ci-{part}", GITHUB_ACTIONS="true", GITHUB_JOB=other)[0].returncode == 2
    assert checks("--ci-browser", GITHUB_ACTIONS="true", GITHUB_JOB="browser")[0].returncode == 2
    result, calls = checks(f"--ci-{part}", GITHUB_ACTIONS="true", GITHUB_JOB=part, CHROME_BIN="chrome")
    assert result.returncode == 0
    assert ("ha-check.sh radio" in calls) == (part == "containers") and ("pytest" in calls) == (part == "catalog")
    assert "started ramka ng browser check" not in result.stdout
    assert f"partial checks passed ({part} job)" in result.stdout and "all checks passed" not in result.stdout


@pytest.mark.parametrize("component", ["", "lights", "plants", "ramka", "ramka-ng", "ramka-ng-ha", "ramka-ng-runner"])
def test_the_ci_parts_together_run_every_step_once(checks, tmp_path, component):
    (tmp_path / "tools/ramka_ng_browser_check.mjs").touch()

    def steps(*args, **env):
        result, _ = checks(*args, CHECK_COMPONENT=component, CHROME_BIN="chrome", **env)
        assert result.returncode == 0
        return sorted(line for line in result.stdout.splitlines() if line.startswith("==> "))

    parts = [steps(f"--ci-{part}", GITHUB_ACTIONS="true", GITHUB_JOB=part) for part in ("catalog", "containers")]
    assert all(parts)
    assert sorted(sum(parts, ["==> ramka ng browser check", "==> ramka ng phone check"] if component in ("", "ramka") or "ng" in component else [])) == steps()


@pytest.mark.parametrize("part,step", [("catalog", "pytest"), ("containers", "home-staging-check.py")])
def test_a_failed_step_fails_its_ci_part(checks, part, step):
    result, _ = checks(f"--ci-{part}", GITHUB_ACTIONS="true", GITHUB_JOB=part, fail=step)
    assert result.returncode == 1 and "checks passed" not in result.stdout


def test_ng_keeps_config_startup_and_staging_without_unrelated_runtimes(checks):
    result, calls = checks(CHECK_COMPONENT="ramka-ng", CHROME_BIN="chrome")
    assert result.returncode == 0
    assert "partial checks passed" in result.stdout and "all checks passed" not in result.stdout
    for required in ("test_ramka", "test_assistant", "test_render", "test_docs", "test_catalog",
                     "ramka_ng_browser_check.test.mjs", "ha-check.sh ramka", "home-staging-check.py",
                     "check-ramka-startup.sh", "--only"):
        assert required in calls
    for unrelated in ("notices-hub-check", "recorder-check", "lights-presence", "esphome-check", "ble-reception", "ha-check.sh plants"):
        assert unrelated not in calls


def test_ng_ha_changes_also_exercise_notice_producer(checks):
    result, calls = checks(CHECK_COMPONENT="ramka-ng-ha")
    assert result.returncode == 0
    assert "notices-hub-check.py" in calls and "check-ramka-startup.sh" in calls
    assert "recorder-check.sh" not in calls and "lights-presence-check.py" not in calls


def test_runner_changes_keep_all_views_and_timer_translations(checks, tmp_path):
    (tmp_path / "tools/ramka_ng_browser_check.mjs").touch()
    result, calls = checks(CHECK_COMPONENT="ramka-ng-runner", CHROME_BIN="chrome")
    assert result.returncode == 0
    assert "ramka_ng_browser_check.mjs --out" in calls and "--only" not in calls
    assert "tests/test_timers.py" in calls and "notices-hub-check.py" in calls
