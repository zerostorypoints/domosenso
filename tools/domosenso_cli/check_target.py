"""`domosenso check-target <target>`: test what a target in `domosenso.yaml` says, before a deploy needs it.

Read-only. In order: the URL as written is normalised (`normalised url <from> -> <to>`; the file is
not changed), `GET /api/` with the token, ssh without a password prompt, `configuration.yaml` in the
config directory, and the docker command without a terminal. Each check that passes prints
`ok <check>`; the first that does not ends the command with `FAIL <reason>`. A docker command that
cannot run unattended also gets the fix for that host: the sudoers rule with docker's full path (a
rule for the bare name does not match) and the value for `docker:`. A `local-docker` target is
checked on this machine and has no ssh step. An `ssh-haos` target (SPEC-098) is asked first whether it
is Home Assistant OS, its configuration is looked for inside the Core container, and a Docker that
the SSH app's Protection mode blocks is named as that. `init` runs the same checks on the target it writes.
"""
from __future__ import annotations

import argparse
import asyncio
import re
import shlex
from dataclasses import replace

from domosenso_cli.errors import DomosensoError
from domosenso_cli.ha_api import HA
from domosenso_cli.home import HAOS_CONFIG, SSH_HAOS, HomeConfig, Target
from domosenso_cli.report import Reporter
from domosenso_cli.targets import STDERR_TAIL, normalise_url, open_target

CONFIGURATION = "configuration.yaml"
# sudo with no terminal to ask on, in the wording of sudo 1.8 and 1.9, and of `sudo -n`.
SUDO_ASKS = re.compile(r"sudo: .*(password|no tty present|terminal is required|askpass)", re.IGNORECASE)
NOT_FOUND = re.compile(r"command not found|: not found")
# The SSH app's own wrapper says so; a login that finds the real client first sees no socket instead.
PROTECTED = re.compile(r"PROTECTION MODE ENABLED|cannot connect to the docker daemon|failed to connect to the docker api",
                       re.IGNORECASE)
SOCKET_DENIED = re.compile(r"permission denied.*docker", re.IGNORECASE | re.DOTALL)
# The login and docker's full path in one call. A login without a terminal often has a shorter PATH
# than sudo's or an interactive shell's, so the usual places are tried after `command -v`.
_WHO_SCRIPT = (
    'id -un; command -v "$1" || for p in /usr/local/bin/docker /usr/bin/docker; do '
    'if [ -x "$p" ]; then echo "$p"; break; fi; done'
)

NEEDS_PASSWORD = "docker needs a password"
NOT_ON_PATH = "docker is not on PATH"
NO_SOCKET = "docker socket permission denied"
PROTECTION_MODE = "docker blocked by Protection mode"


def _said(text: str) -> str:
    """The end of a command's output on one line, for a `FAIL` reason."""
    return " ".join(text.split())[-STDERR_TAIL:]


async def _api(t: Target) -> str | None:
    try:
        async with HA.for_target(t) as ha:
            status = await ha.http_status("/api/")
    except DomosensoError as exc:
        return f"api: {exc}"
    if status == 401:
        return "api: HTTP 401 (the token was refused)"
    return None if status == 200 else f"api: HTTP {status}"


async def _haos(t: Target) -> tuple[str | None, str | None]:
    """The Home Assistant OS version, or the reason this is not one the tool can use."""
    try:
        async with HA.for_target(t) as ha:
            info = await ha.call("supervisor/api", endpoint="/info", method="get")
    except DomosensoError as exc:
        if "unknown_command" in str(exc):
            return None, "haos: no Supervisor (Home Assistant Container is kind ssh-docker)"
        if "unauthorized" in str(exc):
            return None, "haos: the token is not an administrator's"
        return None, f"haos: {exc}"
    if not isinstance(info, dict):
        return None, "haos: the Supervisor gave no information"
    if not info.get("hassos"):
        return None, "haos: a Supervised install, which is not supported"
    return str(info["hassos"]), None


def _haos_host(io, rep: Reporter) -> str | None:
    """Docker, then the configuration in the Core container; the reason of the first that fails."""
    code, out, err = io.host_run([*io.docker, "ps"])
    if code != 0:
        said = err + out
        return PROTECTION_MODE if PROTECTED.search(said) else f"docker ps exited {code}: {_said(said)}"
    rep.line("ok", "docker")
    code, out = io.exec(["test", "-f", f"{HAOS_CONFIG}/{CONFIGURATION}"])
    if code != 0:
        return f"config: {_said(out) or f'no {CONFIGURATION} in {HAOS_CONFIG}'}"
    rep.line("ok", "config")
    return None


def _who(io, binary: str) -> tuple[str | None, str | None]:
    """The login on the docker host and the full path of its docker, each None when not found."""
    _code, out, _err = io.host_run(["sh", "-c", _WHO_SCRIPT, "sh", binary])
    lines = out.split()
    user = lines[0] if lines else None
    path = next((line for line in lines[1:] if line.startswith("/")), None)
    return user, path


def _docker(io, rep: Reporter) -> str | None:
    argv = io.docker
    code, out, err = io.host_run([*argv, "ps"])
    if code == 0:
        return None
    said = err + out
    if SUDO_ASKS.search(said):
        reason = NEEDS_PASSWORD
    elif code == 127 or NOT_FOUND.search(said):
        reason = NOT_ON_PATH
    elif SOCKET_DENIED.search(said):
        reason = NO_SOCKET
    else:
        return f"docker ps exited {code}: {_said(said)}"
    user, path = _who(io, argv[-1])
    if path and reason == NOT_ON_PATH:
        rep.line("docker:", shlex.join([*argv[:-1], path]))
    elif path and user:
        rep.line("sudoers", f"{user} ALL=(root) NOPASSWD: {path}")
        rep.line("docker:", shlex.join(["sudo", "-n", path]))
    return reason


def check(t: Target, rep: Reporter) -> str | None:
    """Prints the lines for target `t`; the reason of the first failed check, None when all passed."""
    url = normalise_url(t.url)
    if url != t.url:
        rep.line("normalised", "url", t.url, "->", url)
    reason = asyncio.run(_api(replace(t, url=url)))
    if reason:
        return reason
    rep.line("ok", "api")
    if t.kind == SSH_HAOS:
        version, reason = asyncio.run(_haos(replace(t, url=url)))
        if reason:
            return reason
        rep.line("ok", "haos", version)
    io = open_target(t)
    if t.kind != "local-docker":
        code, _out, err = io.host_run(["true"])
        if code != 0:
            return f"ssh: {_said(err) or f'exited {code}'}"
        rep.line("ok", "ssh")
    else:
        rep.line("skip", "ssh", t.kind)
    if t.kind == SSH_HAOS:
        return _haos_host(io, rep)
    if io.host_run(["test", "-f", f"{t.config}/{CONFIGURATION}"])[0] != 0:
        return f"config: no {CONFIGURATION} in {t.config}"
    rep.line("ok", "config")
    reason = _docker(io, rep)
    if reason:
        return reason
    rep.line("ok", "docker")
    return None


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("target", help="a target named in domosenso.yaml")


def run(args: argparse.Namespace, rep: Reporter) -> int:
    home = HomeConfig.load(args.home)
    if args.target not in home.targets:
        raise DomosensoError(f"no target {args.target} in domosenso.yaml")
    reason = check(home.targets[args.target], rep)
    return rep.fail(reason) if reason else rep.ok()
