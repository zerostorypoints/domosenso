"""Home Assistant OS as a deploy target: kind `ssh-haos` (SPEC-098)."""
from __future__ import annotations

import json
import shlex
from pathlib import Path

import pytest
import yaml

from domosenso_cli import check_target, deploy, snapshot
from domosenso_cli.build import CACHE_DIR
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.lock import Lock
from domosenso_cli.targets import open_target
from fakes import FakeHA, FakeTarget
from test_cli_deploy import CLEAN, RESTART_ACTION, Home, Resources, cli, fakes, on_target  # noqa: F401
from test_cli_home_cmds import MANIFEST as PANEL, catalog, checked, edit_home, home, release, run  # noqa: F401
from test_cli_target_state import MANIFEST, ha_with, home_with_ramka, main_json, plan_output
from test_cli_targets import remote, stubs  # noqa: F401 (fixtures)

HAOS = {"kind": "ssh-haos", "host": "domosenso@ha.example", "url": "http://ha.example:8123", "token_file": "token"}
INFO = {"hassos": "18.0", "supervisor": "2026.12.0", "homeassistant": "2026.12.2"}
PROTECTED = "PROTECTION MODE ENABLED!\nTo be able to use this command, you'll need to disable\n"
NO_SOCKET = ("failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct "
             "and if the daemon is running: dial unix /var/run/docker.sock: connect: no such file or directory\n")
OLD_NO_SOCKET = "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n"


def write_home(root, **targets):
    root.mkdir(parents=True, exist_ok=True)
    (root / "domosenso.yaml").write_text(json.dumps({
        "catalog": "c", "config_dir": "home-assistant", "esphome_dir": "esphome", "targets": targets, "components": {}}))
    return root


def on_haos(home_: Home, name="production"):
    """The home declares `name` on Home Assistant OS; its other targets stay as they are."""
    path = home_.root / "domosenso.yaml"
    declaration = yaml.safe_load(path.read_text())
    declaration["targets"][name] = {**HAOS, "token_file": str(home_.root / "token")}
    path.write_text(yaml.safe_dump(declaration))


# --- declaration ------------------------------------------------------------------------------


def test_the_target_needs_no_container_config_or_docker(tmp_path):
    target = HomeConfig.load(write_home(tmp_path, production=HAOS)).targets["production"]
    assert (target.kind, target.host) == ("ssh-haos", "domosenso@ha.example")
    assert (target.container, target.config, target.docker) == ("homeassistant", "/config", "sudo -n docker")


@pytest.mark.parametrize("fields", [
    {k: v for k, v in HAOS.items() if k != "host"},
    {k: v for k, v in HAOS.items() if k != "token_file"},
])
def test_a_wrong_declaration_is_refused(tmp_path, fields):
    with pytest.raises(DomosensoError):
        HomeConfig.load(write_home(tmp_path, production=fields))


@pytest.mark.parametrize("key", ["container", "config", "docker"])
def test_a_field_of_the_other_kinds_is_refused_by_name(tmp_path, key):
    with pytest.raises(DomosensoError, match=rf"targets\.production: '{key}' is not one of"):
        HomeConfig.load(write_home(tmp_path, production={**HAOS, key: "x"}))


def test_a_mistyped_kind_is_what_the_message_names(tmp_path):
    with pytest.raises(DomosensoError, match=r"targets\.production\.kind: 'ssh-hoas'"):
        HomeConfig.load(write_home(tmp_path, production={**HAOS, "kind": "ssh-hoas"}))


@pytest.mark.parametrize("kind", ["local-docker", "ssh-docker"])
@pytest.mark.parametrize("missing", ["container", "config"])
def test_the_other_kinds_still_need_container_and_config(tmp_path, kind, missing):
    fields = {**HAOS, "kind": kind, "container": "hass", "config": "/c"}
    HomeConfig.load(write_home(tmp_path / "whole", production=fields))
    del fields[missing]
    with pytest.raises(DomosensoError, match=missing):
        HomeConfig.load(write_home(tmp_path / "part", production=fields))


# --- transport --------------------------------------------------------------------------------


def test_files_go_through_the_core_container_and_nothing_restarts_it(tmp_path, stubs):
    sudo = tmp_path / "bin" / "sudo"  # the app's login is an ordinary user with passwordless sudo
    sudo.write_text('#!/bin/sh\n[ "$1" = -n ] || exit 9\nshift\nexec "$@"\n')
    sudo.chmod(0o755)
    io = open_target(HomeConfig.load(write_home(tmp_path / "repo", production=HAOS)).targets["production"])
    io.put({"packages/a.yaml": b"a: 1\n"})
    assert io.read("packages/a.yaml") == b"a: 1\n"
    assert io.exec(["true"])[0] == 0
    with pytest.raises(DomosensoError, match="Supervisor"):
        io.restart()
    sent = [shlex.split(argv[-1]) for _tool, argv, _mark in stubs.calls("ssh")]
    assert sent[0] == ["sudo", "-n", "docker", "exec", "-i", "homeassistant", "tar", "-x", "-C", "/config"]
    assert all(words[:4] == ["sudo", "-n", "docker", "exec"] and "homeassistant" in words for words in sent)


# --- check-target -----------------------------------------------------------------------------


@pytest.fixture
def haos(remote, monkeypatch):
    """`remote`, declared as Home Assistant OS; `box.info` answers the Supervisor's `/info`."""
    write_home(remote.home, production=HAOS)
    remote.info = lambda fields: INFO
    remote.asked = []

    def answer(fields):
        remote.asked.append(fields)
        return remote.info(fields)

    monkeypatch.setattr(check_target.HA, "for_target", classmethod(
        lambda cls, t: FakeHA({"supervisor/api": answer}, http_statuses=remote.statuses)))
    return remote


def test_check_target_success(haos):
    code, out = haos.run()
    assert (code, out.splitlines()) == (0, ["ok api", "ok haos 18.0", "ok ssh", "ok docker", "ok config", "ok"])
    assert haos.asked == [{"endpoint": "/info", "method": "get"}]
    assert haos.remote_commands() == [
        "true", "sudo -n docker ps", "sudo -n docker exec homeassistant test -f /config/configuration.yaml"]


def refuse(message):
    def answer(_fields):
        raise DomosensoError(message)
    return answer


@pytest.mark.parametrize("info, reason", [
    (refuse("supervisor/api: unknown_command Unknown command."), "no Supervisor"),
    (refuse("supervisor/api: unauthorized Unauthorized"), "administrator"),
    (refuse("supervisor/api: no result within 30 s"), "no result within 30 s"),
    (lambda _: {**INFO, "hassos": None}, "Supervised"),
    (lambda _: None, "Supervisor"),
])
def test_check_target_not_haos_stops_before_ssh(haos, info, reason):
    haos.info = info
    code, out = haos.run()
    lines = out.splitlines()
    assert (code, lines[:-1]) == (1, ["ok api"])
    assert lines[-1].startswith("FAIL haos: ") and reason in lines[-1]
    assert haos.remote_commands() == []


@pytest.mark.parametrize("out, err", [("", PROTECTED), (PROTECTED, ""), ("", NO_SOCKET), ("", OLD_NO_SOCKET)])
def test_check_target_names_protection_mode(haos, out, err):
    code, text = haos.run(["docker ps", 1, out, err])
    assert (code, text.splitlines()) == (
        1, ["ok api", "ok haos 18.0", "ok ssh", "FAIL docker blocked by Protection mode"])


@pytest.mark.parametrize("status,error", [(127, "zsh: command not found: docker"),
                                          (1, "sudo: a password is required")])
def test_check_target_never_advises_sudo(haos, status, error):
    code, out = haos.run(["docker ps", status, "", error + "\n"])
    assert code == 1 and "sudoers" not in out and "docker:" not in out
    assert out.splitlines()[-1].startswith(f"FAIL docker ps exited {status}: ")


def test_check_target_config_is_tested_in_the_container(haos):
    code, out = haos.run(["test -f", 1, "", ""])
    assert (code, out.splitlines()[-1]) == (1, "FAIL config: no configuration.yaml in /config")
    code, out = haos.run(["test -f", 1, "", "Error response from daemon: No such container: homeassistant\n"])
    assert code == 1 and "No such container" in out.splitlines()[-1]


# --- deploy and rollback ----------------------------------------------------------------------


@pytest.fixture
def deployed(tmp_path, fakes, capsys, monkeypatch):
    """One file deployed to Home Assistant OS, ready to roll back."""
    monkeypatch.setattr(deploy, "API_WAIT_S", 0.05)
    monkeypatch.setattr(deploy, "API_POLL_S", 0.01)
    home_ = Home(tmp_path)
    home_.write("packages/mine.yaml", "b: 2\n")
    home_.declare(targets=("staging",))
    on_haos(home_, "staging")
    target = FakeTarget(home_.target_dir, check_output=CLEAN)
    on_target(target, "packages/mine.yaml", "b: 1\n")
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home_, "deploy", "staging", "--apply") == 0, capsys.readouterr().out
    assert target.restarts == 0 and fakes["ha"].calls.count((RESTART_ACTION, {})) == 1
    fakes["ha"].calls.clear()
    capsys.readouterr()
    return home_, target, fakes["ha"]


def test_rollback_restarts_core_through_its_action(deployed, capsys):
    home_, target, ha = deployed
    assert cli(home_, "rollback", "staging") == 0, capsys.readouterr().out
    assert (home_.target_dir / "packages/mine.yaml").read_text() == "b: 1\n"
    assert ha.calls.count((RESTART_ACTION, {})) == 1 and target.restarts == 0


@pytest.mark.parametrize("break_it", ["action refused", "same process"])
def test_a_rollback_whose_restart_fails_says_the_files_are_back(deployed, capsys, break_it):
    home_, target, ha = deployed
    if break_it == "action refused":
        ha.responses[RESTART_ACTION] = refuse("POST /api/services/homeassistant/restart: HTTP 500")
    else:
        target.core_status = "123 @400000000000000a00000000\n"
    assert cli(home_, "rollback", "staging") == 1
    last = capsys.readouterr().out.splitlines()[-1]
    assert last.startswith("FAIL ") and "the files are restored: restart Home Assistant" in last
    assert "do not run rollback again" in last  # a second one would undo the deploy before this one
    assert "domosenso verify staging --baseline" in last
    assert (home_.target_dir / "packages/mine.yaml").read_text() == "b: 1\n"
    assert target.restarts == 0


def test_a_rollback_whose_resources_fail_can_be_repeated(deployed, capsys):
    home_, target, ha = deployed
    listed = ha.responses["lovelace/resources"]
    ha.responses["lovelace/resources"] = refuse("lovelace/resources: websocket failed")
    assert cli(home_, "rollback", "staging") == 1
    last = capsys.readouterr().out.splitlines()[-1]
    assert "websocket failed" in last and "the files are restored, the resources are not" in last
    assert "run domosenso rollback staging " in last
    ha.responses["lovelace/resources"] = listed
    assert cli(home_, "rollback", "staging") == 0, capsys.readouterr().out
    assert (home_.target_dir / "packages/mine.yaml").read_text() == "b: 1\n"


# --- host.installs ----------------------------------------------------------------------------

CONTAINER_ONLY = {**MANIFEST, "host": {"installs": ["container"]}}
BOTH = {**MANIFEST, "host": {"installs": ["container", "haos"]}}


def digest(lines):
    return next(line for line in lines if line.startswith("hash "))


def test_deploy_refuses_a_component_not_for_haos(tmp_path, fakes, capsys):
    home_ = home_with_ramka(tmp_path, manifest=CONTAINER_ONLY)
    target = FakeTarget(home_.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=ha_with())
    container_lines = plan_output(home_, capsys)[1]
    assert "not-for-haos ramka" not in container_lines, "a Container home sees no change"

    on_haos(home_)
    code, lines = plan_output(home_, capsys)
    assert code == 0 and "not-for-haos ramka" in lines, "a plan reports; it does not fail"
    assert digest(lines) != digest(container_lines)
    plan = main_json(home_, capsys)["data"][0]["plan"]
    assert plan["not_for_haos"] == ["ramka"] and "target_check" in plan["deployment"]["reasons"]
    assert cli(home_, "deploy", "production", "--apply") == 1
    assert capsys.readouterr().out.splitlines()[-1] == "FAIL not for Home Assistant OS: ramka", "before confirming"
    assert target.files_put == 0 and target.execs == []


def test_a_component_for_haos_keeps_its_plan_hash(tmp_path, fakes, capsys):
    home_ = home_with_ramka(tmp_path, manifest=BOTH)
    fakes.update(target=FakeTarget(home_.target_dir, check_output=CLEAN), ha=ha_with())
    before = plan_output(home_, capsys)[1]
    on_haos(home_)
    assert plan_output(home_, capsys)[1] == before


def test_an_unreadable_manifest_is_a_warning(tmp_path, fakes, capsys):
    home_ = home_with_ramka(tmp_path, manifest=BOTH)
    fakes.update(target=FakeTarget(home_.target_dir, check_output=CLEAN), ha=ha_with())
    on_haos(home_)
    (home_.root / CACHE_DIR / "components" / "ramka" / "0.1.1" / "component.yaml").unlink()  # and no catalog
    code, lines = plan_output(home_, capsys)
    assert code == 0 and [line for line in lines if line.startswith("warning installs not checked: ramka: ")]


def test_a_manifest_that_lists_no_install_type_is_not_for_haos(tmp_path, fakes, capsys):
    home_ = home_with_ramka(tmp_path)  # MANIFEST has no host.installs
    fakes.update(target=FakeTarget(home_.target_dir, check_output=CLEAN), ha=ha_with())
    on_haos(home_)
    assert "not-for-haos ramka" in plan_output(home_, capsys)[1]


@pytest.mark.parametrize("cid", ["backup", "remote-access"])
def test_the_catalogs_container_components_are_refused(tmp_path, cid):
    from domosenso_cli import host_installs
    from domosenso_cli.build import load_manifest

    config = HomeConfig.load(write_home(tmp_path, production=HAOS))
    manifest = load_manifest(Path(__file__).resolve().parent.parent / "components" / cid)
    with pytest.raises(DomosensoError, match=f"not for Home Assistant OS: {cid}"):
        host_installs.require(config, cid, manifest)


def panel(version, installs):
    return {"component.yaml": PANEL.format(version=version) + f"host: {{installs: [{installs}]}}\n"}


def files(root):
    return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*")
            if p.is_file() and ".domosenso" not in p.parts}


def test_add_and_update_refuse_before_writing(home, catalog, capsys):
    release(catalog, "1.1.0", panel("1.1.0", "container"))
    release(catalog, "1.2.0", panel("1.2.0", "container, haos"))
    release(catalog, "1.3.0", panel("1.3.0", "container"))
    edit_home(home, targets={"production": HAOS})
    before = files(home)
    code, out = run(home, "add", "panel@1.1.0", capsys=capsys)
    assert (code, out.splitlines()[-1]) == (1, "FAIL not for Home Assistant OS: panel")
    assert files(home) == before

    assert run(home, "add", "panel@1.2.0", capsys=capsys)[0] == 0
    before = files(home)
    code, out = run(home, "update", "panel", capsys=capsys)
    assert (code, out.splitlines()[-1]) == (1, "FAIL not for Home Assistant OS: panel")
    assert files(home) == before and Lock.load(home).components["panel"].version == "1.2.0"


# --- init and snapshot ------------------------------------------------------------------------

INIT = ["--kind", "ssh-haos", "--target", "production", "--host", "domosenso@ha.example",
        "--url", "ha.example:8123/", "--token-file", "~/ha.token"]


def test_init_writes_the_target(tmp_path, catalog, checked, capsys):
    root = tmp_path / "new"
    code, out = run(root, "init", "--catalog", str(catalog), *INIT, capsys=capsys)
    assert code == 0, out
    assert yaml.safe_load((root / "domosenso.yaml").read_text())["targets"] == {"production": {
        "kind": "ssh-haos", "host": "domosenso@ha.example", "url": "http://ha.example:8123",
        "token_file": "~/ha.token"}}
    assert checked.seen[0].kind == "ssh-haos"


@pytest.mark.parametrize("argv, reason", [
    ([*INIT, "--container", "homeassistant"], "--container does not go with --kind ssh-haos"),
    ([a for a in INIT if a not in ("--host", "domosenso@ha.example")], "--target needs --host"),
    (["--kind", "ssh-haos"], "--kind needs --target <name>"),
])
def test_init_refuses_a_wrong_target_before_writing(tmp_path, catalog, checked, capsys, argv, reason):
    root = tmp_path / "new"
    code, out = run(root, "init", "--catalog", str(catalog), *argv, capsys=capsys)
    assert (code, out.splitlines()) == (1, [f"FAIL {reason}"])
    assert not (root / "domosenso.yaml").exists()


def test_snapshot_reads_the_kiosk_profiles(tmp_path, monkeypatch):
    import asyncio

    config = HomeConfig.load(write_home(tmp_path / "repo", production=HAOS))
    config.kiosk_users = ["ramka"]
    box = FakeTarget(tmp_path / "remote")
    box.put({".storage/frontend.user_data_u1": json.dumps({"data": {"language": {"language": "pl"}}}).encode()})
    monkeypatch.setattr(snapshot, "open_target", lambda t: box)
    ha = FakeHA({"config/auth/list": [{"id": "u1", "username": "ramka", "name": "Ramka"}]})
    assert asyncio.run(snapshot.target_profiles(config, config.targets["production"], ha)) == {
        "ramka": {"user_id": "u1", "language": "pl"}}
