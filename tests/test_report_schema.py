"""`schemas/report.schema.json` against the `--json` document real commands print (SPEC-055).

Each command runs in-process through `main`, with the fakes its own tests use, so the schema is
held to what `Reporter` writes and not to a hand-made sample.
"""
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from domosenso_cli import verify as verify_cmd
from domosenso_cli.main import main
from fakes import FakeHA, FakeTarget
from test_cli_deploy import Home, Resources, fakes, on_target  # noqa: F401 - `fakes` is a fixture
from test_cli_home_cmds import HA, added, catalog, home  # noqa: F401 - fixtures
from test_cli_targets import SUDO_PROMPT, WHO, remote  # noqa: F401 - `remote` is a fixture
from test_cli_verify import BASELINE, responses, states, write_home

SCHEMA = json.loads((Path(__file__).resolve().parent.parent / "schemas" / "report.schema.json").read_text())
VALIDATOR = Draft202012Validator(SCHEMA)


def document(capsys, *argv: str) -> tuple[int, dict]:
    """The exit code and the one JSON document of a command, checked against the schema."""
    capsys.readouterr()
    code = main([*argv, "--json"])
    out = capsys.readouterr().out
    assert out.count("\n") == 1, out
    doc = json.loads(out)
    assert [e.message for e in VALIDATOR.iter_errors(doc)] == []
    assert code == (0 if doc["result"] == "ok" else 1)
    return code, doc


def test_schema_is_a_schema():
    Draft202012Validator.check_schema(SCHEMA)


def test_check_target_ok_and_fail(remote, capsys):  # noqa: F811
    code, doc = document(capsys, "--home", str(remote.home), "check-target", "production")
    assert code == 0 and "reason" not in doc and ["ok", "docker"] in doc["lines"]
    remote.declare(docker="sudo docker")
    remote.run(["sudo docker ps", 1, "", SUDO_PROMPT], WHO)  # sets the rules; this run is not the one judged
    code, doc = document(capsys, "--home", str(remote.home), "check-target", "production")
    assert (code, doc["reason"]) == (1, "docker needs a password")


def test_deploy_plan(tmp_path, fakes, capsys):  # noqa: F811
    home = Home(tmp_path)  # noqa: F811
    home.managed("packages/ramka.yaml", "a: 2\n")
    target = FakeTarget(home.target_dir)
    on_target(target, "packages/ramka.yaml", "a: 1\n")
    home.declare()
    fakes.update(target=target, ha=Resources([]).ha())
    code, doc = document(capsys, "--home", str(home.root), "deploy", "staging", "--plan")
    assert code == 0 and ["change", "packages/ramka.yaml"] in doc["lines"]
    assert doc["data"][0]["plan"]["change"] == ["packages/ramka.yaml"]


def test_verify_verified_and_not(tmp_path, monkeypatch, capsys):
    root = write_home(tmp_path)
    baseline = tmp_path / "base.json"
    baseline.write_text(json.dumps(BASELINE))
    now = responses()
    monkeypatch.setattr(verify_cmd.HA, "for_target", classmethod(lambda cls, t: FakeHA(now)))
    code, doc = document(capsys, "--home", str(root), "verify", "staging", "--baseline", str(baseline))
    assert code == 0 and doc["lines"][-1] == ["verified"]
    changed = states()
    changed[0]["state"] = "off"
    now = responses(changed)
    code, doc = document(capsys, "--home", str(root), "verify", "staging", "--baseline", str(baseline))
    assert code == 1 and doc["reason"].startswith("not verified: ") and doc["data"][0]["failed"]


def test_status_ok_and_unclassified(added, capsys):  # noqa: F811
    code, doc = document(capsys, "--home", str(added), "status")
    assert code == 0 and any(line[0] == "component" for line in doc["lines"])
    (added / HA / "stray.txt").write_text("?\n")
    code, doc = document(capsys, "--home", str(added), "status")
    assert (code, doc["reason"]) == (1, "1 unclassified")


@pytest.mark.parametrize("doc", [
    {"lines": [], "result": "FAIL"},  # a FAIL names its reason
    {"lines": [], "result": "ok", "reason": "x"},  # and only a FAIL has one
    {"lines": [["add", 1]], "result": "ok"},  # every field of a line is text
    {"lines": [[]], "result": "ok"},  # a line starts with its kind
    {"lines": ["add a.yaml"], "result": "ok"},  # a line is a list, not the printed text
    {"result": "ok"},
    {"lines": [], "result": "done"},
])
def test_schema_refuses(doc):
    assert not VALIDATOR.is_valid(doc)


def test_schema_takes_the_other_shapes_of_data():
    """`discover` prints `data` as one object and `recommend` adds `scan` (docs/COMPATIBILITY.md)."""
    assert VALIDATOR.is_valid({"lines": [], "data": {"flows": []}, "result": "ok"})
    assert VALIDATOR.is_valid({"lines": [], "data": [{"id": "x"}], "scan": {"found": {}}, "result": "ok"})
