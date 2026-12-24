"""`domosenso verify` after `domosenso rollback`: the notices of what the target runs again (SPEC-077)."""
import json
from pathlib import Path

import pytest

from domosenso_cli import deploy, notices_index
from domosenso_cli import verify as verify_cmd
from domosenso_cli.errors import DomosensoError
from domosenso_cli.main import main
from fakes import FakeHA, FakeTarget
from test_cli_deploy import CLEAN, Home, Resources, clock, plan_for, run_apply, run_rollback  # noqa: F401 - `clock` is autouse
from test_cli_verify import BASELINE, responses, states

KINDS_SENSOR = "sensor.domosenso_notice_kinds"
DIFFERS = f"index-differs notices {KINDS_SENSOR} index in Home Assistant differs from the rendered one: deploy"
NOT_LOADED = (f"index-differs notices {KINDS_SENSOR} index in Home Assistant differs from the one put back "
              "on the target: restart Home Assistant")


def render(home: Home, cid: str, revision: int = 1) -> None:
    """What `render` leaves for a component with one kind of notice: its notices file and the home's index."""
    kind = {"id": f"{cid}.alpha", "revision": revision, "class": "condition"}
    home.managed(f"{notices_index.SOURCES}/{cid}.json", json.dumps(
        {"component": cid, "version": "0.1.1", "kinds": [kind], "strings": {"en": {"notice.t": cid}}}), cid=cid)
    notices_index.write(home.config_obj(), home.lock)


def running(kinds: dict[str, int], gone: tuple[str, ...] = ()) -> list[dict]:
    """The states of a Home Assistant that loaded an index of `kinds` (id -> revision), each producer
    alive; `gone` are the entities the registry kept of a removed package."""
    attributes = {eid: {"notices": []} for eid in (f"sensor.{kid.split('.')[0]}_notices" for kid in kinds)}
    if kinds:
        attributes[KINDS_SENSOR] = {"kinds": {kid: {"revision": rev} for kid, rev in kinds.items()}}
    return (states() + [{"entity_id": eid, "state": "0", "attributes": a} for eid, a in attributes.items()]
            + [{"entity_id": eid, "state": "unavailable", "attributes": {"restored": True}} for eid in gone])


GONE = running({}, gone=("sensor.weather_notices", KINDS_SENSOR))


@pytest.fixture
def verify(tmp_path, monkeypatch, capsys):
    """Run `verify staging` on Home Assistant with these states; returns the exit code and the notices lines."""
    def run(home: Home, target: FakeTarget, state_list: list[dict]) -> tuple[int, list[str]]:
        home.declare()
        monkeypatch.setattr(verify_cmd.HA, "for_target", classmethod(lambda cls, t: FakeHA(responses(state_list))))
        monkeypatch.setattr(verify_cmd, "open_target", lambda t: target)
        baseline = tmp_path / "base.json"
        baseline.write_text(json.dumps(BASELINE))
        capsys.readouterr()
        code = main(["--home", str(home.root), "verify", "staging", "--baseline", str(baseline)])
        return code, [line for line in capsys.readouterr().out.splitlines() if "notices" in line.split()[1:2]
                      or line.startswith("FAIL notices")]
    return run


def home_and_target(tmp_path: Path) -> tuple[Home, FakeTarget]:
    home = Home(tmp_path)
    return home, FakeTarget(home.target_dir, check_output=CLEAN)


def apply(home: Home, target: FakeTarget) -> str:
    return run_apply(home, target, Resources([]).ha(), plan_for(home, target))


def rollback(home: Home, target: FakeTarget) -> str:
    return run_rollback(home, target, Resources([]).ha())


def test_first_deploy_rolled_back_is_verified(tmp_path, verify):
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)
    assert verify(home, target, running({"weather.alpha": 1})) == (0, ["ok notices (1)"])
    rollback(home, target)
    assert verify(home, target, GONE) == (0, ["ok notices (0)"])


def test_rollback_to_a_deploy_with_notices(tmp_path, verify):
    """The producers of the deploy before are still checked, and only those."""
    home, target = home_and_target(tmp_path)
    render(home, "plants")
    apply(home, target)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    assert verify(home, target, running({"plants.alpha": 1}, gone=("sensor.weather_notices",))) == (
        0, ["ok notices (1)"])
    code, lines = verify(home, target, [
        s for s in running({"plants.alpha": 1}) if s["entity_id"] != "sensor.plants_notices"])
    assert code == 1
    assert "producer-missing notices sensor.plants_notices does not exist in Home Assistant" in lines


def test_every_deploy_rolled_back_in_turn(tmp_path, verify):
    home, target = home_and_target(tmp_path)
    render(home, "plants")
    apply(home, target)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    rollback(home, target)
    assert verify(home, target, GONE) == (0, ["ok notices (0)"])


@pytest.mark.parametrize("before", [(), ("plants",)])
def test_rollback_home_assistant_did_not_load_fails(tmp_path, verify, before):
    """The files are back, but Home Assistant still runs the index of the deploy that was taken back."""
    home, target = home_and_target(tmp_path)
    for cid in before:
        render(home, cid)
        apply(home, target)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    code, lines = verify(home, target, running({f"{cid}.alpha": 1 for cid in (*before, "weather")}))
    assert code == 1 and NOT_LOADED in lines


def test_a_normal_deploy_still_fails(tmp_path, verify):
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)
    assert verify(home, target, GONE) == (1, [
        "FAIL notices: 2 differences", "producer-unavailable notices sensor.weather_notices unavailable", DIFFERS])
    render(home, "weather", revision=2)  # rendered, not deployed
    assert verify(home, target, running({"weather.alpha": 1})) == (1, ["FAIL notices: 1 differences", DIFFERS])


def test_a_deploy_after_the_rollback_still_fails(tmp_path, verify):
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    apply(home, target)
    code, lines = verify(home, target, GONE)
    assert code == 1 and DIFFERS in lines


def test_never_deployed_still_fails(tmp_path, verify):
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    code, lines = verify(home, target, states())
    assert code == 1 and DIFFERS in lines


def test_a_half_restored_target_still_fails(tmp_path, verify, monkeypatch):
    """A rollback that was cut off marks nothing, so the target is not taken for one that was put back."""
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)

    def cut_off(paths):
        raise DomosensoError("link dropped")
    with monkeypatch.context() as m:
        m.setattr(target, "delete", cut_off)
        with pytest.raises(DomosensoError):
            rollback(home, target)
    code, lines = verify(home, target, GONE)
    assert code == 1 and DIFFERS in lines


@pytest.mark.parametrize("broken", ["{not json", '{"notice": 1}', None])
def test_a_target_that_cannot_be_read_is_judged_as_before(tmp_path, verify, broken):
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    if broken is None:
        target.put({deploy.RECORD: b"{"})
    else:
        target.put({f"{notices_index.WWW}/kinds.json": broken.encode()})
    code, lines = verify(home, target, GONE)
    assert code == 1 and DIFFERS in lines


def test_an_index_lost_on_the_target_still_fails(tmp_path, verify):
    """The target's record names a `kinds.json` that is gone: not a target without notices."""
    home, target = home_and_target(tmp_path)
    render(home, "plants")
    apply(home, target)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    target.delete([notices_index.KINDS])
    code, lines = verify(home, target, states())
    assert code == 1 and DIFFERS in lines


def test_a_later_deploy_that_wrote_nothing_changes_nothing(tmp_path, verify):
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)
    target.fail_put_after = target.files_put  # the backup on the target, before any other write
    with pytest.raises(DomosensoError, match="nothing was deployed"):
        apply(home, target)
    assert verify(home, target, GONE) == (0, ["ok notices (0)"])


def test_a_later_deploy_left_half_done_still_fails(tmp_path, verify, monkeypatch):
    """One deploy was put back, a later one was not: the target is not what it was before them."""
    home, target = home_and_target(tmp_path)
    render(home, "weather")
    apply(home, target)
    rollback(home, target)

    def cut_off(*_):
        raise DomosensoError("link dropped")
    with monkeypatch.context() as m:
        target.fail_put_after = target.files_put + len(deploy.BACKUP_FILES) + 1  # before the record
        m.setattr(target, "delete", cut_off)  # and its restore fails too
        with pytest.raises(DomosensoError, match="half deployed"):
            apply(home, target)
    code, lines = verify(home, target, GONE)
    assert code == 1 and DIFFERS in lines
