"""One heavy check at a time on this machine: `python3 tools/queue_run.py -- <command>`.

Several sessions work side by side, each in a worktree of this clone. Two full suites at once take
longer than one after the other and leave the machine unusable. The lock file stands in the clone's
common git directory; the system drops the lock when the process ends, however it ends. After
WAIT_MINUTES the command runs anyway: a forgotten process must not block the others for ever."""
from __future__ import annotations

import os
from pathlib import Path
import subprocess
import sys
import time

HELD = "DOMOSENSO_QUEUE_HELD"
WAIT_MINUTES = 30


def lock_file() -> Path:
    common = subprocess.check_output(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
                                     text=True, stderr=subprocess.DEVNULL).strip()
    return Path(common) / "domosenso-heavy-check.lock"


def acquire(what: str, *, path: Path | None = None, wait: float = WAIT_MINUTES * 60, step: float = 2) -> int | None:
    """Waits for the lock and returns its descriptor, to be kept open. None: no lock is needed or possible."""
    if os.environ.get(HELD) or os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS") == "true":
        return None
    try:
        import fcntl
        fd = os.open(path or lock_file(), os.O_RDWR | os.O_CREAT, 0o600)
    except (ImportError, OSError, subprocess.CalledProcessError):
        return None
    until, told = time.monotonic() + wait, False
    while True:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except BlockingIOError:
            if not told:
                holder = os.pread(fd, 400, 0).decode(errors="replace").strip()
                print(f"queue: waiting for {holder or 'another heavy check'}", file=sys.stderr, flush=True)
                told = True
            if time.monotonic() >= until:
                print("queue: waited long enough, running beside it", file=sys.stderr, flush=True)
                os.close(fd)
                os.environ[HELD] = "1"      # what this process starts must not wait as long again
                return None
            time.sleep(step)
    os.ftruncate(fd, 0)
    os.pwrite(fd, f"{what} in {Path.cwd()} (pid {os.getpid()})".encode(), 0)
    os.environ[HELD] = "1"
    return fd


if __name__ == "__main__":
    command = sys.argv[1:]
    if command[:1] == ["--"]:
        command = command[1:]
    if not command:
        sys.exit("usage: python3 tools/queue_run.py -- <command>")
    descriptor = acquire(" ".join(command)[:200])
    os.environ[HELD] = "1"      # also without a lock: the command must not come here again
    # The command stays this process's child, so that what it starts cannot keep the lock by inheriting it.
    child = subprocess.Popen(command)
    import signal
    for number in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(number, lambda got, _frame: child.send_signal(got))
    code = child.wait()
    sys.exit(128 - code if code < 0 else code)
