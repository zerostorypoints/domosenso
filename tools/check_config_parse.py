"""Count the errors in the output of Home Assistant's `check_config --json`.

check_config counts an invalid template-blueprint instance as an error, but an invalid
automation-blueprint instance only as a log line ("Blueprint ... generated invalid automation"),
with exit code 0 even under --fail-on-warnings (HA 2026.9.2), and a package it refuses to set up
only as a warning. An option an integration does not know (`Invalid config for 'template' at
packages/x.yaml, line 9: ...`) is a log line too, though the entities it belongs to then do not exist
(HA 2026.11.3, SPEC-081). The count here is the JSON document's `total_errors`, plus those packages,
plus those lines. Log lines may come before and after the document (the deploy's
`exec` merges stderr into stdout); output with no document counts as NO_JSON errors.

    uv run tools/check_config_parse.py <label> <stdout file> <stderr file>

prints the lines tools/ha-check.sh shows and writes the count to `<stdout file>.count`.
"""
from __future__ import annotations

import json
import re
import sys
from collections.abc import Collection
from pathlib import Path

NO_JSON = 999
CUT = 300
_LOGGED = re.compile(r"^ERROR:.*generated invalid .*$", re.M)
# Only the first line of a block carries the logger's prefix.
_INVALID = re.compile(r"^(?:ERROR:[\w.]+:)?(Invalid config for '.*)$", re.M)
_INVALID_AT = re.compile(r"^Invalid config for '[^']*'.*? at (?:/config/)?(.+?), line \d+: ")
_START = re.compile(r"^\{$", re.M)  # the document is indented: its opening brace is alone on a line


def _document(stdout: str) -> dict:
    match = _START.search(stdout)
    if match is None:
        raise ValueError("no line holding only '{'")
    document, _end = json.JSONDecoder().raw_decode(stdout, match.start())
    if not isinstance(document, dict):
        raise ValueError(f"the document is a {type(document).__name__}, not an object")
    return document


def _parse(stdout: str) -> tuple[dict | None, list[str], str | None]:
    """(document or None, blueprint log lines, the reason there is no document)."""
    logged = _LOGGED.findall(stdout)
    try:
        return _document(stdout), logged, None
    except ValueError as e:
        return None, logged, f"no JSON output ({e})"


def _failed_packages(document: dict) -> int:
    """Packages Home Assistant refused to set up. check_config lists them under warnings
    (`homeassistant.packages.<name>`: "Setup of package '<name>' failed: ..."), not in total_errors,
    though none of the package's entities then exists."""
    return sum(
        1
        for domain, messages in (document.get("warnings") or {}).items()
        if domain.startswith("homeassistant.packages.")
        for message in messages
        if isinstance(message, str) and message.startswith("Setup of package")
    )


def _invalid_options(stdout: str, document: dict) -> list[str]:
    """The `Invalid config for ...` log lines the document does not report itself."""
    told = "\n".join(str(message) for kind in ("errors", "warnings")
                     for messages in (document.get(kind) or {}).values() for message in messages)
    return [line for line in _INVALID.findall(stdout) if line not in told]


def _in(line: str, files: Collection[str] | None) -> bool:
    """Whether the line is about one of `files`; None stands for every file."""
    at = _INVALID_AT.match(line)
    return files is None or (at is not None and at[1] in files)


def _errors(document: dict, logged: list[str]) -> int:
    return document.get("total_errors", 0) + _failed_packages(document) + len(logged)


def count_errors(stdout: str) -> tuple[int, list[str]]:
    """(errors, the log lines counted); (NO_JSON, [reason]) when there is no document."""
    document, logged, reason = _parse(stdout)
    if document is None:
        return NO_JSON, [reason]
    logged = logged + _invalid_options(stdout, document)
    return _errors(document, logged), logged


def summarize(label: str, stdout: str, files: Collection[str] | None = None) -> tuple[int, list[str]]:
    """The count and the lines to show: a summary, then each error and warning. With `files` (paths
    from the config folder) an invalid option elsewhere is a warning and does not count: a deploy
    answers for the files of its components, not for the home's own."""
    document, logged, reason = _parse(stdout)
    if document is None:
        return NO_JSON, [f"{label}: {reason}"]
    invalid = _invalid_options(stdout, document)
    counted = [line for line in invalid if _in(line, files)]
    elsewhere = [line for line in invalid if not _in(line, files)]
    n = _errors(document, logged + counted)
    sources = f"{len(logged)} from blueprint log lines" + (f", {len(counted)} invalid options" if counted else "")
    lines = [f"{label}: {n} errors ({sources}), {document.get('total_warnings', 0) + len(elsewhere)} warnings"]
    for kind in ("errors", "warnings"):
        for domain, messages in (document.get(kind) or {}).items():
            for message in messages:
                lines.append(f"  {kind[:-1]} [{domain}] {str(message)[:CUT]}")
    lines.extend(f"  error [log] {line[:CUT]}" for line in logged + counted)
    lines.extend(f"  warning [log] {line[:CUT]}" for line in elsewhere)
    return n, lines


def main(argv: list[str]) -> int:
    label, stdout_file, _stderr_file = argv
    n, lines = summarize(label, Path(stdout_file).read_text(errors="replace"))
    for line in lines:
        print(line)
    Path(f"{stdout_file}.count").write_text(str(n))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
