"""Test doubles shared by the `domosenso` command's tests."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from domosenso_cli.errors import DomosensoError
from domosenso_cli.targets import COMMAND_TIMEOUT_S, LocalFiles


class FakeHA:
    """Stands in for `domosenso_cli.ha_api.HA`.

    `responses` maps a websocket type (`"lovelace/resources"`), GET path (`"/api/states"`), or
    `"POST <path>"` to a result or callable `(fields) -> result` for a stateful fake. A key
    that is not there fails like a rejected call. `calls` records `(type or path, fields)`;
    `http_statuses` gives `http_status` answers per path (default 200); each probe is recorded as
    `("http_status", {"path": path})`. `core_states` are the states `/api/config` reports, one per
    read, the last one from then on (`["NOT_RUNNING", "RUNNING"]`: a restart seen once); it only
    applies while `responses` has no `/api/config` of its own.
    """

    def __init__(self, responses: dict[str, Any] | None = None, http_statuses: dict[str, int] | None = None,
                 core_states: list[str] | None = None):
        self.responses = dict(responses or {})
        self.http_statuses = dict(http_statuses or {})
        self.calls: list[tuple[str, dict]] = []
        if core_states is not None and "/api/config" not in self.responses:
            left = list(core_states)
            self.responses["/api/config"] = lambda _: {
                "state": left.pop(0) if len(left) > 1 else left[0], "recovery_mode": False}

    async def __aenter__(self) -> FakeHA:
        return self

    async def __aexit__(self, *exc: object) -> None:
        return None

    def _answer(self, key: str, fields: dict) -> Any:
        self.calls.append((key, fields))
        if key not in self.responses:
            raise DomosensoError(f"{key}: unknown (FakeHA has no response)")
        value = self.responses[key]
        return value(fields) if callable(value) else value

    async def call(self, type: str, **fields: Any) -> Any:
        return self._answer(type, fields)

    async def rest_get(self, path: str) -> Any:
        return self._answer(path, {})

    async def rest_post(self, path: str, data: dict, *, timeout: float | None = None) -> None:
        self._answer(f"POST {path}", data)

    async def http_status(self, path: str) -> int:
        self.calls.append(("http_status", {"path": path}))
        return self.http_statuses.get(path, 200)

    async def subscribe(self, event_type: str) -> int:
        self.calls.append(("subscribe_events", {"event_type": event_type}))
        return len(self.calls)

    async def next_event(self, subscription: int, timeout: float) -> dict | None:
        """The next of `events` (a list of event dicts), or None when it is used up."""
        events = self.responses.get("events") or []
        return events.pop(0) if events else None


class FakeClock:
    """Time for a command that waits: `sleep` moves `now` on and returns at once, so a test of a
    three-minute wait takes none. `sleeps` records each wait asked for."""

    def __init__(self) -> None:
        self.t = 0.0
        self.sleeps: list[float] = []

    def now(self) -> float:
        return self.t

    async def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)
        self.t += seconds


class FakeTarget(LocalFiles):
    """Stands in for a `TargetIO` (`domosenso_cli.targets`): the files are a directory, `root`.

    `exec` answers `(0, check_output)` for an argv that contains `check_config`, `(0, "")` otherwise,
    and records every argv in `execs` and its timeout in `exec_timeouts`; `restarts` counts `restart`
    calls. `files_put` counts the files every `put` has written. `fail_put_after=N` makes the `put`
    that would write file N+1 (counted across puts) write the ones before it and raise, once, like
    a copy cut off by a dropped link that then comes back.
    """

    def __init__(self, root: Path, check_output: str = "{}", fail_put_after: int | None = None):
        super().__init__(root)
        self.check_output = check_output
        self.fail_put_after = fail_put_after
        self.core_status: str | None = None  # optionally pin the process across reads
        self.files_put = 0
        self.restarts = 0
        self.execs: list[list[str]] = []
        self.exec_timeouts: list[float] = []

    def put(self, files: dict[str, bytes]) -> None:
        for path, data in files.items():
            if self.fail_put_after is not None and self.files_put >= self.fail_put_after:
                done, self.fail_put_after = self.fail_put_after, None
                raise DomosensoError(f"put interrupted after {done} files")
            super().put({path: data})
            self.files_put += 1

    def exec(self, argv: list[str], timeout_s: float | None = None) -> tuple[int, str]:
        self.execs.append(list(argv))
        self.exec_timeouts.append(timeout_s or COMMAND_TIMEOUT_S)
        if argv == ["s6-svstat", "-o", "pid,updownsince", "/run/service/home-assistant"]:
            return 0, self.core_status or f"{100 + len(self.execs)} @400000000000000a00000000\n"
        return 0, self.check_output if "check_config" in argv else ""

    def restart(self, timeout_s: int = 120) -> None:
        self.restarts += 1
