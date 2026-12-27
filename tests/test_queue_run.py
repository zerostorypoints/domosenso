"""One heavy check at a time on a machine (tools/queue_run.py)."""
import os
import subprocess
import sys
import time
from pathlib import Path

import pytest

import queue_run

TOOL = Path(queue_run.__file__)


@pytest.fixture
def free(monkeypatch):
    for name in (queue_run.HELD, "CI", "GITHUB_ACTIONS"):
        monkeypatch.delenv(name, raising=False)
    yield monkeypatch
    os.environ.pop(queue_run.HELD, None)


def test_the_second_waits_for_the_first_and_says_for_whom(free, tmp_path, capsys):
    lock = tmp_path / "lock"
    first = queue_run.acquire("first suite", path=lock)
    assert first is not None
    assert queue_run.acquire("nested", path=lock) is None      # what the holder starts does not wait for it
    os.environ.pop(queue_run.HELD)
    assert queue_run.acquire("second", path=lock, wait=0.1, step=0.05) is None
    said = capsys.readouterr().err
    assert "waiting for first suite" in said and "long enough" in said
    os.close(first)
    assert os.environ.pop(queue_run.HELD) == "1", "what it starts does not wait again"
    second = queue_run.acquire("second", path=lock, wait=0)
    assert second is not None
    os.close(second)


def test_ci_never_waits(free, tmp_path):
    free.setenv("GITHUB_ACTIONS", "true")
    assert queue_run.acquire("suite", path=tmp_path / "lock") is None
    assert not (tmp_path / "lock").exists()


def test_the_command_keeps_its_result_and_leaves_the_lock(free, tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    run = lambda *command: subprocess.run([sys.executable, str(TOOL), "--", *command], cwd=tmp_path, capture_output=True, text=True)
    assert run("sh", "-c", f"echo ${queue_run.HELD}; exit 7").stdout == "1\n"
    assert run("sh", "-c", "exit 7").returncode == 7
    # A helper that outlives its command holds nothing up.
    began = time.monotonic()
    run("sh", "-c", "sleep 20 >/dev/null 2>&1 &")
    assert run("true").returncode == 0 and time.monotonic() - began < 10


def test_every_heavy_check_waits_its_turn():
    root = TOOL.parents[1]
    assert "queue_run.py" in (root / "tools/check-all.sh").read_text()
    assert "queue_run.py" in (root / "tools/ramka_ng_browser_check.mjs").read_text()
    assert "queue_run" in (root / "tests/conftest.py").read_text()


@pytest.mark.parametrize("args,waits", [([], True), (["tests/"], True), (["--junitxml", "/tmp/x.xml"], True),
                                        (["tests/test_timers.py"], False), (["./tests/test_timers.py::test_a"], False), (["-k", "timers"], False)])
def test_only_the_whole_suite_waits(args, waits, free, tmp_path, monkeypatch):
    asked = []
    monkeypatch.setattr(queue_run, "acquire", lambda what: asked.append(what))
    root = TOOL.parents[1]
    config = pytest.Config.fromdictargs({}, ["-p", "no:cacheprovider", "-c", str(root / "pyproject.toml"), *args])
    import importlib.util
    spec = importlib.util.spec_from_file_location("the_conftest", root / "tests/conftest.py")
    conftest = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(conftest)
    conftest.pytest_configure(config)
    assert bool(asked) == waits
