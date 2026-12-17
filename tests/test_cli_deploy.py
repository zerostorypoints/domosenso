"""`domosenso deploy` and `rollback` against `FakeTarget` and `FakeHA` (SPEC-002 sections 1.6 and 4.3)."""
import asyncio
import io
import json
import re
import tarfile
import threading
from pathlib import Path

import pytest
import yaml

from domosenso_cli import cmd_deploy, deploy, deployment, inventory
from domosenso_cli.build import CACHE_DIR, sha256
from domosenso_cli.errors import DomosensoError
from domosenso_cli.home import HomeConfig
from domosenso_cli.lock import FileRecord, Lock, LockEntry
from domosenso_cli.main import main
from domosenso_cli.resources import Action
from domosenso_cli.stamps import stamp
from fakes import FakeHA, FakeTarget

CONFIG = "home-assistant"
COMMIT = "a" * 40
CARD = "/local/domosenso/ramka/0.1.1/cards/agenda-card.js"
BLUEPRINT_LINE = "ERROR:homeassistant.components.automation:Blueprint 'x' generated invalid automation with inputs {}"
CLEAN = json.dumps({"total_errors": 0, "total_warnings": 0, "errors": {}, "warnings": {}}, indent=2)
RESTART_ACTION = "POST /api/services/homeassistant/restart"


class Resources:
    """Home Assistant's `lovelace/resources` collection, for FakeHA."""

    def __init__(self, items: list[dict]):
        self.items = [dict(i) for i in items]
        self.next_id = 100

    def _update(self, f):
        item = next(i for i in self.items if i["id"] == f["resource_id"])
        item.update(url=f["url"], type=f["res_type"])

    def _create(self, f):
        self.next_id += 1
        item = {"id": str(self.next_id), "url": f["url"], "type": f["res_type"]}
        self.items.append(item)
        return item

    def _delete(self, f):
        self.items = [i for i in self.items if i["id"] != f["resource_id"]]

    def ha(self) -> FakeHA:
        return FakeHA({
            "lovelace/resources": lambda f: [dict(i) for i in self.items],
            "lovelace/resources/update": self._update,
            "lovelace/resources/create": self._create,
            "lovelace/resources/delete": self._delete,
            RESTART_ACTION: None,
            "/api/config": {"state": "RUNNING", "recovery_mode": False},
        })

    def urls(self) -> dict[str, str]:
        return {i["id"]: i["url"] for i in self.items}


class Home:
    """A home repository in a temporary directory: config files, a lock, and a declaration."""

    def __init__(self, tmp_path: Path, local=("packages/*.yaml", "dashboards/*.yaml", "www/*.js"),
                 unmanaged=("automations.yaml",)):
        self.root = tmp_path / "home"
        self.config = self.root / CONFIG
        self.config.mkdir(parents=True)
        self.local, self.unmanaged = list(local), list(unmanaged)
        self.lock = Lock()
        self.target_dir = tmp_path / "target"
        self.target_dir.mkdir()

    def write(self, rel: str, text: str) -> Path:
        path = self.config / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    def managed(self, rel: str, text: str, cid: str = "ramka", layer: str = "managed") -> None:
        path = self.write(rel, text)
        entry = self.lock.components.setdefault(cid, LockEntry("0.1.1", f"{cid}/0.1.1", COMMIT))
        entry.files[f"{CONFIG}/{rel}"] = FileRecord(sha256(path.read_bytes()), "templates/x.j2", layer)

    def sync_inventory(self) -> None:
        """packages/domosenso.yaml as `render` would leave it for this lock and these dev renders (SPEC-023)."""
        inventory.write(self.config_obj(), self.lock)

    def config_obj(self) -> HomeConfig:
        return HomeConfig(
            root=self.root, catalog="c", config_dir=self.config, esphome_dir=self.root / "esphome",
            targets={}, components={}, local=self.local, unmanaged_on_target=self.unmanaged,
        )

    def declare(self, targets=("staging", "production")) -> None:
        """domosenso.yaml and domosenso.lock on disk, for runs through `main`."""
        token = self.root / "token"
        token.write_text("t")
        declaration = {
            "catalog": "c", "config_dir": CONFIG, "esphome_dir": "esphome",
            "targets": {
                name: {"kind": "local-docker", "container": name, "config": "../target", "url": "http://x",
                       "token_file": str(token)}
                for name in targets
            },
            "components": {}, "local": self.local, "unmanaged_on_target": self.unmanaged,
        }
        (self.root / "domosenso.yaml").write_text(yaml.safe_dump(declaration))
        self.lock.save(self.root)
        for cid, entry in self.lock.components.items():  # the tag's extract, which a render leaves there
            cached = self.root / CACHE_DIR / "components" / cid / entry.version
            cached.mkdir(parents=True, exist_ok=True)
            (cached / "component.yaml").write_text(yaml.safe_dump({"id": cid, "version": entry.version}))
        self.sync_inventory()


def on_target(target: FakeTarget, rel: str, text: str) -> None:
    target.put({rel: text.encode()})


def target_files(target_dir: Path) -> dict[str, str]:
    """Every file on the target except the deploy backups, with its sha256."""
    out = {}
    for path in sorted(target_dir.rglob("*")):
        rel = path.relative_to(target_dir).as_posix()
        if path.is_file() and not rel.startswith(".domosenso/predeploy-"):
            out[rel] = sha256(path.read_bytes())
    return out


def record(target_dir: Path) -> dict | None:
    path = target_dir / deploy.RECORD
    return json.loads(path.read_text()) if path.is_file() else None


def plan_for(home: Home, target: FakeTarget, existing: list[dict] | None = None) -> deploy.Plan:
    home.sync_inventory()
    return deploy.make_plan(home.config_obj(), home.lock, target, existing or [])


def run_apply(home: Home, target: FakeTarget, ha: FakeHA, plan: deploy.Plan, remove_orphans=(), prune=False,
              name: str = "staging") -> str:
    return asyncio.run(deploy.apply(home.config_obj(), home.lock, plan, target, ha, list(remove_orphans), prune,
                                    target=name))


def run_rollback(home: Home, target: FakeTarget, ha: FakeHA, deploy_id: str | None = None) -> str:
    return asyncio.run(deploy.rollback(home.config_obj(), target, ha, deploy_id, target="staging"))


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    """A deploy id per call, one second apart: tests deploy several times within one real second."""
    ticks = iter(range(10**6))
    monkeypatch.setattr(deploy, "_new_id", lambda: f"20261021T12{next(ticks):04d}Z")


@pytest.fixture
def fakes(monkeypatch):
    """Route the command's target and Home Assistant to fakes; returns a dict to fill per test."""
    box: dict = {}
    monkeypatch.setattr(cmd_deploy, "open_target", lambda t: box["target"])
    monkeypatch.setattr(cmd_deploy, "connect", lambda t: box["ha"])
    return box


def cli(home: Home, *argv: str) -> int:
    return main(["--home", str(home.root), *argv])


# --- plan -------------------------------------------------------------------------------------


def test_plan_lines(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 2\n")
    home.managed("dashboards/ramka.en.yaml", "views: []\n")
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir)
    on_target(target, "packages/ramka.yaml", "a: 1\n")
    on_target(target, "dashboards/ramka.en.yaml", "views: []\n")

    plan = plan_for(home, target)
    assert plan.add == ["packages/domosenso.yaml", "packages/mine.yaml"]
    assert plan.change == ["packages/ramka.yaml"]
    assert plan.keep == ["dashboards/ramka.en.yaml"]
    assert plan.remove == [] and plan.orphan == []
    assert plan.restart is True
    assert len(plan.hash) == deploy.HASH_LENGTH

    home.declare()
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--plan") == 0
    lines = capsys.readouterr().out.splitlines()
    assert lines == [
        "add packages/domosenso.yaml",
        "add packages/mine.yaml",
        "change packages/ramka.yaml",
        "keep dashboards/ramka.en.yaml",
        "restart: yes",
        f"hash {plan.hash}",
        "ok",
    ]
    assert target.execs == [] and target.restarts == 0  # a plan writes nothing


def test_plan_lists_resource_actions(tmp_path):
    home = Home(tmp_path)
    home.lock.components["ramka"] = LockEntry("0.1.1", "ramka/0.1.1", COMMIT, resources=[CARD])
    plan = plan_for(home, FakeTarget(home.target_dir), [{"id": "r1", "url": "/local/agenda-card.js?v=6", "type": "module"}])
    assert plan.resources == [Action("update", CARD, "r1", "/local/agenda-card.js?v=6")]
    assert ["resource", "update", CARD, "from", "/local/agenda-card.js?v=6"] in deploy.plan_lines(plan)


def test_change_limited_to_www_and_dashboards_needs_no_restart(tmp_path):
    home = Home(tmp_path)
    home.write("www/radar-card.js", "x")
    home.write("dashboards/home.yaml", "views: []\n")
    assert plan_for(home, FakeTarget(home.target_dir)).restart is False


def test_plan_hash_changes_with_content(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir)
    first = plan_for(home, target).hash
    home.write("packages/mine.yaml", "b: 2\n")
    assert plan_for(home, target).hash != first


def test_esphome_files_in_the_lock_are_not_carried(tmp_path):
    home = Home(tmp_path)
    device = home.root / "esphome" / "ramka.yaml"
    device.parent.mkdir()
    device.write_text("esphome: {}\n")
    entry = home.lock.components.setdefault("ramka", LockEntry("0.1.1", "ramka/0.1.1", COMMIT))
    entry.files["esphome/ramka.yaml"] = FileRecord(sha256(device.read_bytes()), "esphome/x.yaml", "instance")
    plan = plan_for(home, FakeTarget(home.target_dir))
    assert plan.add == [inventory.PACKAGE]  # the inventory, not the device file


def test_hand_edited_managed_file_is_refused(tmp_path):
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 1\n")
    home.write("packages/ramka.yaml", "a: edited\n")
    with pytest.raises(DomosensoError, match=f"hand-edited: {CONFIG}/packages/ramka.yaml"):
        plan_for(home, FakeTarget(home.target_dir))


def test_dev_render_goes_to_staging_but_not_production(tmp_path):
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 1\n")
    home.write("packages/ramka.yaml", stamp("ramka", "0.1.1", "abcdef1", dirty=True) + "a: 2\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    plan = plan_for(home, target)
    assert plan.dirty == ["packages/ramka.yaml"]
    with pytest.raises(DomosensoError, match="dev render: packages/ramka.yaml"):
        run_apply(home, target, Resources([]).ha(), plan, name="production")
    assert target_files(home.target_dir) == {}
    run_apply(home, target, Resources([]).ha(), plan, name="staging")
    assert (home.target_dir / "packages/ramka.yaml").read_text().endswith("a: 2\n")


# --- --allow-dirty (SPEC-019 A) ---------------------------------------------------------------

DIRTY = "packages/ramka.yaml"


def dirty_home(tmp_path) -> Home:
    home = Home(tmp_path)
    home.managed(DIRTY, "a: 1\n")
    home.write(DIRTY, stamp("ramka", "0.1.1", "abcdef1", dirty=True) + "a: 2\n")
    home.declare()
    return home


class Terminal(io.StringIO):
    def isatty(self):
        return True


def plan_hash(capsys, home: Home) -> str:
    assert cli(home, "deploy", "production", "--plan") == 0
    return capsys.readouterr().out.splitlines()[-2].removeprefix("hash ")


def test_production_refuses_dirty_without_flag(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    digest = plan_hash(capsys, home)
    assert cli(home, "deploy", "production", "--apply", "--confirm", digest) == 1
    assert f"FAIL dev render: {DIRTY}: production takes only files rendered from a tag" in capsys.readouterr().out
    assert target_files(home.target_dir) == {}


def test_allow_dirty_needs_confirm(tmp_path, fakes, capsys, monkeypatch):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "production", "--apply", "--allow-dirty") == 1
    assert "FAIL dev render needs --confirm" in capsys.readouterr().out
    monkeypatch.setattr("sys.stdin", Terminal("production\n"))  # typing the word is not enough
    assert cli(home, "deploy", "production", "--apply", "--allow-dirty") == 1
    assert "FAIL dev render needs --confirm" in capsys.readouterr().out
    assert target_files(home.target_dir) == {}


def test_allow_dirty_with_confirm_deploys(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    digest = plan_hash(capsys, home)
    assert cli(home, "deploy", "production", "--apply", "--allow-dirty", "--confirm", digest) == 0
    out = capsys.readouterr().out
    assert f"dev-render {DIRTY}" in out
    assert (home.target_dir / DIRTY).read_text().endswith("a: 2\n")
    deployed = record(home.target_dir)
    assert deployed["dev_render"] == {"paths": [DIRTY], "allowed": True}
    plan_json = json.loads((home.target_dir / f".domosenso/predeploy-{deployed['deploy_id']}/plan.json").read_text())
    assert plan_json["dev_render"] == {"paths": [DIRTY], "allowed": True}
    assert plan_json["allow_dirty"] is True
    local = home.root / ".domosenso/deploys/production" / deployed["deploy_id"] / "plan.json"
    assert json.loads(local.read_text())["dev_render"] == {"paths": [DIRTY], "allowed": True}


def test_allow_dirty_stale_hash(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "production", "--apply", "--allow-dirty", "--confirm", "000000000000") == 1
    assert "FAIL the plan changed" in capsys.readouterr().out
    assert target_files(home.target_dir) == {}


def test_allow_dirty_on_a_clean_plan_changes_nothing(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare()
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "production", "--apply", "--allow-dirty", "--confirm", plan_hash(capsys, home)) == 0
    assert "dev_render" not in record(home.target_dir)


def test_clean_plan_hash_unchanged(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    # Recorded before SPEC-019 and SPEC-023 (no component, so no inventory): a plan without dev renders
    # keeps the hash it had.
    assert plan_for(home, FakeTarget(home.target_dir)).hash == "b3f0f3391221"


def test_dirty_keep_changes_hash(tmp_path):
    home = Home(tmp_path)
    home.managed(DIRTY, "a: 1\n")
    target = FakeTarget(home.target_dir)
    on_target(target, DIRTY, "a: 1\n")
    clean = plan_for(home, target)
    assert clean.keep == [DIRTY] and clean.dirty == []
    text = stamp("ramka", "0.1.1", "abcdef1", dirty=True) + "a: 2\n"
    home.write(DIRTY, text)
    on_target(target, DIRTY, text)  # already on the target: still `keep`, but the human must read it
    dirty = plan_for(home, target)
    assert dirty.keep == [DIRTY] and dirty.dirty == [DIRTY]
    assert dirty.hash != clean.hash


def test_plan_warns_target_runs_dev_render(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--apply") == 0
    deploy_id = record(home.target_dir)["deploy_id"]
    capsys.readouterr()
    assert cli(home, "deploy", "staging", "--plan") == 0
    lines = capsys.readouterr().out.splitlines()
    warning = f"warning target runs a dev render: 1 files (deploy {deploy_id})"
    assert warning in lines
    assert lines[lines.index(warning) + 1].startswith("restart:")
    assert record(home.target_dir)["dev_render"] == {"paths": [DIRTY], "allowed": False}


def test_clean_deploy_clears_dev_render(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--apply") == 0
    home.managed(DIRTY, "a: 3\n")  # a render from a tag replaces the dev render
    home.declare()
    assert cli(home, "deploy", "staging", "--apply") == 0
    assert "dev_render" not in record(home.target_dir)
    capsys.readouterr()
    assert cli(home, "deploy", "staging", "--plan") == 0
    assert "target runs a dev render" not in capsys.readouterr().out


def test_allow_dirty_with_plan_fails(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    fakes.update(target=FakeTarget(home.target_dir), ha=Resources([]).ha())
    assert cli(home, "deploy", "production", "--plan", "--allow-dirty") == 1
    assert "FAIL --allow-dirty goes with --apply" in capsys.readouterr().out


def test_staging_takes_dirty_without_flag(tmp_path, fakes, capsys):
    home = dirty_home(tmp_path)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--apply") == 0
    assert (home.target_dir / DIRTY).read_text().endswith("a: 2\n")
    assert cli(home, "deploy", "staging", "--apply", "--allow-dirty") == 0


# --- remove, orphan, unmanaged -----------------------------------------------------------------


def test_plan_removes_file_dropped_from_record(tmp_path):
    """A component's old files, and a local package a component replaced, leave the target."""
    home = Home(tmp_path)
    home.managed("www/domosenso/ramka/0.1.1/cards/agenda-card.js", "new")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "www/domosenso/ramka/0.1.0/cards/agenda-card.js", "old")
    on_target(target, "packages/presence.yaml", "sensor: []\n")
    target.put({deploy.RECORD: json.dumps({"deploy_id": "20261001T000000Z", "files": {
        "www/domosenso/ramka/0.1.0/cards/agenda-card.js": {"sha256": sha256(b"old"), "layer": "managed", "component": "ramka"},
        "packages/presence.yaml": {"sha256": sha256(b"sensor: []\n"), "layer": "local", "component": None},
    }}).encode()})

    plan = plan_for(home, target)
    assert plan.remove == ["packages/presence.yaml", "www/domosenso/ramka/0.1.0/cards/agenda-card.js"]
    assert plan.orphan == []
    assert plan.restart is True  # a package leaves

    deploy_id = run_apply(home, target, Resources([]).ha(), plan)
    files = target_files(home.target_dir)
    assert "packages/presence.yaml" not in files
    assert "www/domosenso/ramka/0.1.0/cards/agenda-card.js" not in files
    assert record(home.target_dir) == {"deploy_id": deploy_id, "files": {
        "www/domosenso/ramka/0.1.1/cards/agenda-card.js": {"sha256": sha256(b"new"), "layer": "managed", "component": "ramka"},
        inventory.PACKAGE: {"sha256": sha256(inventory.content(home.lock, {}, inventory.packages(home.root / "esphome"))), "layer": "managed", "component": None},
    }}


def test_unmanaged_on_target_never_touched(tmp_path):
    home = Home(tmp_path, local=("*.yaml", "packages/*.yaml"), unmanaged=("automations.yaml", "scripts.yaml"))
    home.write("automations.yaml", "[]\n")  # the repository's copy matches a local glob, but is unmanaged
    home.write("secrets.yaml", "token: repo\n")  # Home Assistant's: never written by any command
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "automations.yaml", "- id: '1'\n")
    on_target(target, "scripts.yaml", "{}\n")
    on_target(target, "secrets.yaml", "token: real\n")
    before = target_files(home.target_dir)

    plan = plan_for(home, target)
    assert plan.add == ["packages/mine.yaml"]
    assert plan.change == [] and plan.orphan == [] and plan.remove == []
    assert {"automations.yaml", "scripts.yaml", "secrets.yaml"} <= set(plan.keep)

    run_apply(home, target, Resources([]).ha(), plan)
    after = target_files(home.target_dir)
    for rel in ("automations.yaml", "scripts.yaml", "secrets.yaml"):
        assert after[rel] == before[rel]
    assert set(record(home.target_dir)["files"]) == {"packages/mine.yaml"}


def test_lock_file_under_unmanaged_on_target_is_refused(tmp_path):
    home = Home(tmp_path, unmanaged=("packages/*.yaml",))
    home.managed("packages/ramka.yaml", "a: 1\n")
    with pytest.raises(DomosensoError, match="packages/ramka.yaml.*unmanaged_on_target"):
        plan_for(home, FakeTarget(home.target_dir))


def test_orphan_blocks_apply(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "packages/old.yaml", "sensor: []\n")
    before = target_files(home.target_dir)

    assert plan_for(home, target).orphan == ["packages/old.yaml"]
    home.declare()
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--apply") == 1
    out = capsys.readouterr().out.splitlines()
    assert "orphan packages/old.yaml" in out
    assert out[-1] == "FAIL orphan packages/old.yaml"
    assert target_files(home.target_dir) == before  # nothing written, not even a backup
    assert not (home.target_dir / ".domosenso").exists()
    assert target.execs == [] and target.restarts == 0


def test_remove_orphans_flag(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "packages/old.yaml", "sensor: []\n")
    on_target(target, "packages/other.yaml", "x: 1\n")
    plan = plan_for(home, target)

    with pytest.raises(DomosensoError, match="not an orphan: packages/mine.yaml"):
        run_apply(home, target, Resources([]).ha(), plan, ["packages/old.yaml", "packages/other.yaml", "packages/mine.yaml"])
    with pytest.raises(DomosensoError, match="^orphan packages/other.yaml$"):
        run_apply(home, target, Resources([]).ha(), plan, ["packages/old.yaml"])

    deploy_id = run_apply(home, target, Resources([]).ha(), plan, ["packages/old.yaml", "packages/other.yaml"])
    assert set(target_files(home.target_dir)) == {"packages/mine.yaml", deploy.RECORD}
    backup = tarfile.open(fileobj=io.BytesIO((home.target_dir / f".domosenso/predeploy-{deploy_id}/files.tar").read_bytes()))
    assert sorted(backup.getnames()) == ["packages/old.yaml", "packages/other.yaml"]


# --- apply ------------------------------------------------------------------------------------


def test_apply_writes_backup_and_waits_for_core_restart(tmp_path, monkeypatch):
    monkeypatch.setattr(deploy, "API_POLL_S", 0)
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 2\n")
    home.lock.components["ramka"].resources = [CARD]
    target = FakeTarget(home.target_dir, check_output=f"INFO: starting\n{CLEAN}\n")
    on_target(target, "packages/ramka.yaml", "a: 1\n")
    store = Resources([{"id": "r1", "url": "/local/agenda-card.js?v=6", "type": "module"}])
    ha = store.ha()
    ready = iter([
        {"state": "STARTING", "recovery_mode": False},
        {"state": "RUNNING", "recovery_mode": True},
        {"state": "RUNNING", "recovery_mode": False},
    ])
    ha.responses["/api/config"] = lambda _: next(ready)

    plan = plan_for(home, target, store.items)
    deploy_id = run_apply(home, target, ha, plan)

    assert (home.target_dir / "packages/ramka.yaml").read_text() == "a: 2\n"
    assert record(home.target_dir)["deploy_id"] == deploy_id
    remote = home.target_dir / f".domosenso/predeploy-{deploy_id}"
    local = home.root / ".domosenso" / "deploys" / "staging" / deploy_id
    for directory in (remote, local):
        assert sorted(p.name for p in directory.iterdir()) == sorted(deploy.BACKUP_FILES)
        assert json.loads((directory / "added.json").read_text()) == [deploy.RECORD, inventory.PACKAGE]
        assert json.loads((directory / "resources.json").read_text()) == [
            {"id": "r1", "url": "/local/agenda-card.js?v=6", "type": "module"}]
        files = tarfile.open(fileobj=io.BytesIO((directory / "files.tar").read_bytes()))
        assert files.extractfile("packages/ramka.yaml").read() == b"a: 1\n"
    assert target.execs == [deploy.CORE_STATUS, deploy.CHECK_CONFIG, deploy.CORE_STATUS, deploy.CORE_STATUS]
    assert target.exec_timeouts[1] == deploy.CHECK_CONFIG_TIMEOUT_S
    assert store.urls() == {"r1": CARD}
    assert target.restarts == 0
    assert ha.calls[-4:] == [
        (RESTART_ACTION, {}),
        ("/api/config", {}),
        ("/api/config", {}),
        ("/api/config", {}),
    ]


def test_check_config_errors_restore(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 2\n")
    home.write("packages/mine.yaml", "b: 1\n")
    home.lock.components["ramka"].resources = [CARD]
    target = FakeTarget(home.target_dir, check_output=f"{BLUEPRINT_LINE}\n{CLEAN}\n")
    on_target(target, "packages/ramka.yaml", "a: 1\n")
    before = target_files(home.target_dir)
    store = Resources([])

    home.declare()
    fakes.update(target=target, ha=store.ha())
    assert cli(home, "deploy", "staging", "--apply") == 1
    out = capsys.readouterr().out.splitlines()
    assert out[-1] == "FAIL check_config: 1 errors"
    assert f"error [log] {BLUEPRINT_LINE}" in out
    assert target_files(home.target_dir) == before  # the change undone, the added file and the record gone
    assert target.restarts == 0
    assert store.items == []  # resources come after check_config


def test_check_config_exit_code_alone_fails(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    original_exec = target.exec

    def exec_with_failed_check(argv, timeout_s=None):
        return (1, CLEAN) if argv == deploy.CHECK_CONFIG else original_exec(argv, timeout_s)

    target.exec = exec_with_failed_check
    with pytest.raises(DomosensoError, match=r"check_config: 0 errors \(exit 1\)"):
        run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    assert target_files(home.target_dir) == {}


def test_copy_failure_restores_backup(tmp_path):
    """The copy is cut off after the backup and one file: the target is put back as it was."""
    home = Home(tmp_path)
    home.managed("packages/a.yaml", "a: 2\n")
    home.managed("packages/b.yaml", "b: 2\n")
    home.write("packages/new.yaml", "n: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "packages/a.yaml", "a: 1\n")
    on_target(target, "packages/b.yaml", "b: 1\n")
    target.put({deploy.RECORD: json.dumps({"deploy_id": "20261001T000000Z", "files": {}}).encode()})
    target.fail_put_after = target.files_put + len(deploy.BACKUP_FILES) + 1  # the backup, then one file
    before = target_files(home.target_dir)

    with pytest.raises(DomosensoError, match="copy failed.*interrupted.*restored"):
        run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    assert target_files(home.target_dir) == before
    assert target.execs == [deploy.CORE_STATUS] and target.restarts == 0


def test_restore_failure_says_where_the_backup_is(tmp_path):
    home = Home(tmp_path)
    home.write("packages/new.yaml", "n: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    original_exec = target.exec

    def exec_with_failed_check(argv, timeout_s=None):
        if argv == deploy.CHECK_CONFIG:
            raise DomosensoError("exec timed out")
        return original_exec(argv, timeout_s)

    target.exec = exec_with_failed_check
    target.delete = lambda paths: (_ for _ in ()).throw(DomosensoError("ssh died"))
    with pytest.raises(DomosensoError,
                       match=r"restore failed.*ssh died.*domosenso rollback staging \d{8}T\d{6}Z.*predeploy-"):
        run_apply(home, target, Resources([]).ha(), plan_for(home, target))


def test_dashboard_yaml_parse_error_stops_before_copy(tmp_path):
    home = Home(tmp_path)
    home.write("dashboards/home.yaml", "views: [\n")
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    with pytest.raises(DomosensoError, match="dashboards/home.yaml"):
        run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    assert target_files(home.target_dir) == {}
    assert not (home.target_dir / ".domosenso").exists()
    assert not (home.root / ".domosenso").exists()


def test_dashboard_with_home_assistant_tags_parses(tmp_path):
    home = Home(tmp_path)
    home.write("dashboards/home.yaml", "views: !include views.yaml\ntitle: !secret t\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    assert (home.target_dir / "dashboards/home.yaml").is_file()


def test_resources_failure_restores_files_and_resources(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.lock.components["ramka"] = LockEntry("0.1.1", "ramka/0.1.1", COMMIT, resources=[CARD, "/local/x/two.js"])
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    store = Resources([])
    ha = store.ha()
    created = ha.responses["lovelace/resources/create"]

    def create_once(fields):  # the second create fails
        if store.items:
            raise DomosensoError("lovelace/resources/create: unknown_error")
        return created(fields)

    ha.responses["lovelace/resources/create"] = create_once
    with pytest.raises(DomosensoError, match="resources.*unknown_error.*restored"):
        run_apply(home, target, ha, plan_for(home, target))
    assert target_files(home.target_dir) == {}
    assert store.items == []
    assert target.restarts == 0


def test_api_that_never_answers_fails_after_the_wait(tmp_path, monkeypatch):
    monkeypatch.setattr(deploy, "API_WAIT_S", 0.05)
    monkeypatch.setattr(deploy, "API_POLL_S", 0.01)
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    ha = Resources([]).ha()

    def unavailable(_):
        raise DomosensoError("GET /api/config: HTTP 502")

    ha.responses["/api/config"] = unavailable
    with pytest.raises(DomosensoError, match=r"did not reach RUNNING.*HTTP 502.*rollback staging \d{8}T\d{6}Z"):
        run_apply(home, target, ha, plan_for(home, target))
    assert record(home.target_dir) is not None  # the files are deployed: the record says so, rollback can work
    assert target.restarts == 0


def test_restart_requires_a_new_core_process_even_when_the_api_answers(tmp_path, monkeypatch):
    monkeypatch.setattr(deploy, "API_WAIT_S", 0.05)
    monkeypatch.setattr(deploy, "API_POLL_S", 0.01)
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    target.core_status = "123 @400000000000000a00000000\n"
    ha = Resources([]).ha()

    with pytest.raises(DomosensoError, match=r"previous Home Assistant Core process.*rollback staging"):
        run_apply(home, target, ha, plan_for(home, target))

    assert (RESTART_ACTION, {}) in ha.calls
    assert ("/api/config", {}) not in ha.calls
    assert target.restarts == 0


def test_rejected_core_restart_fails_without_stopping_the_container(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    ha = Resources([]).ha()

    def reject(_):
        raise DomosensoError("POST /api/services/homeassistant/restart: HTTP 403")

    ha.responses[RESTART_ACTION] = reject
    with pytest.raises(DomosensoError, match=r"HTTP 403.*rollback staging"):
        run_apply(home, target, ha, plan_for(home, target))
    assert target.restarts == 0


def test_lost_restart_response_is_verified_without_sending_the_action_again(tmp_path, monkeypatch):
    from domosenso_cli.ha_api import HATransportError

    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    ha = Resources([]).ha()
    real_exec = target.exec

    def with_diagnostic(argv, timeout_s=None):
        rc, out = real_exec(argv, timeout_s)
        return rc, "SSH diagnostic\n" + out if argv == deploy.CORE_STATUS else out

    def disconnect(_):
        raise HATransportError("connection lost after sending the request")

    monkeypatch.setattr(target, "exec", with_diagnostic)
    ha.responses[RESTART_ACTION] = disconnect
    deploy_id = run_apply(home, target, ha, plan_for(home, target))

    assert record(home.target_dir)["deploy_id"] == deploy_id
    assert ha.calls.count((RESTART_ACTION, {})) == 1
    assert ("/api/config", {}) in ha.calls
    assert target.restarts == 0


@pytest.mark.parametrize("kind", ["local-docker", "ssh-docker"])
def test_only_local_direct_core_uses_container_restart(tmp_path, fakes, capsys, monkeypatch, kind):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare(targets=("staging",))
    if kind == "ssh-docker":
        declaration_path = home.root / "domosenso.yaml"
        declaration = yaml.safe_load(declaration_path.read_text())
        declaration["targets"]["staging"].update(kind=kind, host="fixture.example", config="/config")
        declaration_path.write_text(yaml.safe_dump(declaration))

    target = FakeTarget(home.target_dir, check_output=CLEAN)
    ha = Resources([]).ha()
    real_exec = target.exec

    def direct_core(argv, timeout_s=None):
        if argv == deploy.CORE_STATUS:
            return 1, "s6-supervise not running"
        if argv == ["cat", "/proc/1/cmdline"]:
            return 0, "\0".join(["python", "-m", "homeassistant", "-c", "/config", "--skip-pip", ""])
        return real_exec(argv, timeout_s)

    monkeypatch.setattr(target, "exec", direct_core)
    fakes.update(target=target, ha=ha)
    result = cli(home, "deploy", "staging", "--apply")

    assert (RESTART_ACTION, {}) not in ha.calls
    if kind == "local-docker":
        assert result == 0
        assert target.restarts == 1
        assert ("/api/config", {}) in ha.calls
    else:
        assert result == 1
        assert "cannot read Home Assistant Core process" in capsys.readouterr().out
        assert target.files_put == target.restarts == 0


def test_production_needs_confirmation(tmp_path, fakes, capsys, monkeypatch):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare()
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())

    assert cli(home, "deploy", "production", "--apply") == 1  # pytest's stdin is not a terminal
    assert capsys.readouterr().out.splitlines()[-1].startswith("FAIL deploy production needs --confirm")
    assert cli(home, "deploy", "production", "--apply", "--confirm", "000000000000") == 1
    assert "FAIL the plan changed" in capsys.readouterr().out
    assert target_files(home.target_dir) == {}

    class Terminal(io.StringIO):
        def isatty(self):
            return True

    monkeypatch.setattr("sys.stdin", Terminal("yes\n"))
    assert cli(home, "deploy", "production", "--apply") == 1
    assert target_files(home.target_dir) == {}

    monkeypatch.setattr("sys.stdin", Terminal("production\n"))
    assert cli(home, "deploy", "production", "--apply") == 0
    assert (home.target_dir / "packages/mine.yaml").is_file()


def test_production_confirm_with_the_plan_hash(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare()
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "production", "--plan") == 0
    digest = capsys.readouterr().out.splitlines()[-2].removeprefix("hash ")
    assert cli(home, "deploy", "production", "--apply", "--confirm", digest) == 0
    assert capsys.readouterr().out.splitlines()[-2].startswith("deployed ")


# --- rollback ---------------------------------------------------------------------------------


def test_rollback_round_trip(tmp_path, fakes, capsys, monkeypatch):
    monkeypatch.setattr(deploy, "API_WAIT_S", 0.05)
    monkeypatch.setattr(deploy, "API_POLL_S", 0.01)
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 2\n")
    home.managed("www/domosenso/ramka/0.1.1/cards/agenda-card.js", "card")
    home.write("packages/mine.yaml", "b: 1\n")
    home.lock.components["ramka"].resources = [CARD, "/local/domosenso/ramka/0.1.1/cards/clock-card.js"]
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "packages/ramka.yaml", "a: 1\n")
    on_target(target, "packages/old.yaml", "sensor: []\n")
    on_target(target, "automations.yaml", "[]\n")
    store = Resources([
        {"id": "r1", "url": "/local/agenda-card.js?v=6", "type": "module"},
        {"id": "r2", "url": "/local/unwanted.js", "type": "module"},
    ])
    start_files, start_urls = target_files(home.target_dir), store.urls()

    home.declare(targets=("staging",))
    fakes.update(target=target, ha=store.ha())
    assert cli(home, "deploy", "staging", "--apply", "--remove-orphans", "packages/old.yaml", "--prune-resources") == 0
    assert target_files(home.target_dir) != start_files
    assert store.urls() != start_urls
    capsys.readouterr()

    # HTTP 200 on /api/ is not "ready": Home Assistant answers it while it is still starting (#49).
    ready = iter([{"state": "NOT_RUNNING"}, {"state": "STARTING"}])
    fakes["ha"].responses["/api/config"] = lambda _: next(ready, {"state": "RUNNING", "recovery_mode": False})
    fakes["ha"].calls.clear()
    assert cli(home, "rollback", "staging") == 0
    assert target_files(home.target_dir) == start_files
    assert sorted(store.urls().values()) == sorted(start_urls.values())
    assert store.urls()["r1"] == start_urls["r1"]  # updated back in place, under its id
    assert target.restarts == 1  # rollback can recover even when the Core restart action is unavailable
    assert [key for key, _ in fakes["ha"].calls].count("/api/config") == 3


def test_rollback_restores_the_previous_record(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    store = Resources([])
    first = run_apply(home, target, store.ha(), plan_for(home, target))
    first_record = (home.target_dir / deploy.RECORD).read_bytes()
    home.write("packages/mine.yaml", "b: 2\n")
    second = run_apply(home, target, store.ha(), plan_for(home, target))
    assert second != first

    assert run_rollback(home, target, store.ha()) == second
    assert (home.target_dir / deploy.RECORD).read_bytes() == first_record
    assert (home.target_dir / "packages/mine.yaml").read_text() == "b: 1\n"


def test_rollback_refuses_a_deploy_that_is_not_the_last(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    store = Resources([])
    first = run_apply(home, target, store.ha(), plan_for(home, target))
    home.write("packages/mine.yaml", "b: 2\n")
    second = run_apply(home, target, store.ha(), plan_for(home, target))
    with pytest.raises(DomosensoError, match=f"{first} is not the last deploy on staging.*{second}"):
        run_rollback(home, target, store.ha(), first)
    run_rollback(home, target, store.ha(), second)
    run_rollback(home, target, store.ha(), first)
    assert target_files(home.target_dir) == {}


def test_rollback_reads_the_target_backup_when_the_local_copy_is_gone(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    store = Resources([])
    deploy_id = run_apply(home, target, store.ha(), plan_for(home, target))
    for path in (home.root / ".domosenso" / "deploys" / "staging" / deploy_id).iterdir():
        path.unlink()
    (home.root / ".domosenso" / "deploys" / "staging" / deploy_id).rmdir()
    run_rollback(home, target, store.ha())
    assert target_files(home.target_dir) == {}


def test_rollback_rejects_a_malformed_deploy_id(tmp_path):
    home = Home(tmp_path)
    with pytest.raises(DomosensoError, match="deploy id"):
        run_rollback(home, FakeTarget(home.target_dir), Resources([]).ha(), "../../etc")


def test_rollback_without_a_record_fails(tmp_path):
    home = Home(tmp_path)
    with pytest.raises(DomosensoError, match="no deploy recorded"):
        run_rollback(home, FakeTarget(home.target_dir), Resources([]).ha())


def test_a_second_deploy_in_the_same_second_waits_for_a_new_id(tmp_path, monkeypatch):
    ids = iter(["20261021T120000Z", "20261021T120000Z", "20261021T120001Z"])
    monkeypatch.setattr(deploy, "_new_id", lambda: next(ids))
    monkeypatch.setattr(deploy, "ID_WAIT_S", 0)
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    assert run_apply(home, target, Resources([]).ha(), plan_for(home, target)) == "20261021T120000Z"
    home.write("packages/mine.yaml", "b: 2\n")
    assert run_apply(home, target, Resources([]).ha(), plan_for(home, target)) == "20261021T120001Z"


def test_production_in_json_mode_needs_confirm_even_on_a_terminal(tmp_path, fakes, capsys, monkeypatch):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare()
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())

    class Terminal(io.StringIO):
        def isatty(self):
            return True

    monkeypatch.setattr("sys.stdin", Terminal("production\n"))
    assert cli(home, "deploy", "production", "--apply", "--json") == 1
    document = json.loads(capsys.readouterr().out)
    assert document["result"] == "FAIL" and "--confirm" in document["reason"]
    assert document["data"][0]["plan"]["add"] == ["packages/mine.yaml"]
    assert target_files(home.target_dir) == {}


def test_a_file_that_appears_after_the_plan_is_backed_up(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=f"{BLUEPRINT_LINE}\n{CLEAN}")
    plan = plan_for(home, target)
    assert plan.add == ["packages/mine.yaml"]
    on_target(target, "packages/mine.yaml", "someone else's\n")
    with pytest.raises(DomosensoError, match="check_config"):
        run_apply(home, target, Resources([]).ha(), plan)
    assert (home.target_dir / "packages/mine.yaml").read_text() == "someone else's\n"


def test_resources_that_cannot_be_restored_still_restore_files(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.lock.components["ramka"] = LockEntry("0.1.1", "ramka/0.1.1", COMMIT, resources=[CARD])
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    ha = Resources([]).ha()
    ha.responses.pop("lovelace/resources/create")  # create fails; the restore's list call works, then
    listing = ha.responses["lovelace/resources"]
    calls = iter(range(10))
    ha.responses["lovelace/resources"] = lambda f: listing(f) if next(calls) == 0 else (_ for _ in ()).throw(
        DomosensoError("connection lost"))
    with pytest.raises(DomosensoError, match=r"resources failed.*files are restored; resources are not.*rollback staging"):
        run_apply(home, target, ha, plan_for(home, target))
    assert target_files(home.target_dir) == {}


def test_rollback_refuses_a_record_with_a_malformed_deploy_id(tmp_path):
    home = Home(tmp_path)
    target = FakeTarget(home.target_dir)
    target.put({deploy.RECORD: json.dumps({"deploy_id": "../../x", "files": {}}).encode()})
    with pytest.raises(DomosensoError, match="not a deploy id"):
        run_rollback(home, target, Resources([]).ha())


def test_configuration_yaml_is_carried(tmp_path):
    """The home's own configuration.yaml: copied like any declared file, never generated or edited."""
    home = Home(tmp_path, local=("packages/*.yaml",), unmanaged=())  # no glob names it
    home.write("configuration.yaml", "homeassistant: {packages: !include_dir_named packages}\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "configuration.yaml", "homeassistant: {}\n")
    plan = plan_for(home, target)
    assert plan.change == ["configuration.yaml"] and plan.restart is True
    assert ["change", "configuration.yaml"] in deploy.plan_lines(plan)
    run_apply(home, target, Resources([]).ha(), plan)
    assert (home.target_dir / "configuration.yaml").read_text() == "homeassistant: {packages: !include_dir_named packages}\n"
    assert record(home.target_dir)["files"]["configuration.yaml"] == {
        "sha256": sha256(b"homeassistant: {packages: !include_dir_named packages}\n"), "layer": "instance",
        "component": None}
    again = plan_for(home, target)
    assert again.change == [] and again.add == [] and "configuration.yaml" in again.keep


def test_cut_off_copy_whose_restore_fails_rolls_back_by_id(tmp_path, monkeypatch):
    """ssh drops mid-copy and the restore fails too: the half-copied deploy never wrote its record,
    yet `rollback <its id>` (and the default rollback) must put the target back as it was before it."""
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    store = Resources([{"id": "r1", "url": "/local/x.js", "type": "module"}])
    first = run_apply(home, target, store.ha(), plan_for(home, target))
    start_files, start_record, start_urls = target_files(home.target_dir), record(home.target_dir), store.urls()

    home.managed("packages/ramka.yaml", "a: 2\n")
    home.write("packages/new.yaml", "n: 1\n")
    home.write("packages/zz.yaml", "z: 1\n")  # written after new.yaml; the record comes last of all
    target.fail_put_after = target.files_put + len(deploy.BACKUP_FILES) + 1
    real_delete, broken = target.delete, {"left": 1}

    def delete(paths):  # the link is still down when the restore deletes the added files
        if broken["left"]:
            broken["left"] -= 1
            raise DomosensoError("ssh died")
        real_delete(paths)

    monkeypatch.setattr(target, "delete", delete)
    with pytest.raises(DomosensoError, match=r"restore failed.*domosenso rollback staging (\d{8}T\d{6}Z)") as failed:
        run_apply(home, target, store.ha(), plan_for(home, target))
    second = re.search(r"rollback staging (\d{8}T\d{6}Z)", str(failed.value))[1]
    assert record(home.target_dir) == start_record  # the record never got there
    assert target_files(home.target_dir) != start_files  # half copied

    assert run_rollback(home, target, store.ha()) == second  # the default finds the deploy that never completed
    assert target_files(home.target_dir) == start_files
    assert record(home.target_dir) == start_record and record(home.target_dir)["deploy_id"] == first
    assert store.urls() == start_urls

    with pytest.raises(DomosensoError, match="already rolled back"):
        run_rollback(home, target, store.ha(), second)
    assert run_rollback(home, target, store.ha()) == first  # the default is the record's deploy again


def test_cut_off_copy_whose_restore_fails_rolls_back_by_explicit_id(tmp_path, monkeypatch):
    home = Home(tmp_path)
    home.write("packages/a.yaml", "a: 1\n")
    home.write("packages/b.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    target.fail_put_after = len(deploy.BACKUP_FILES) + 1
    monkeypatch.setattr(target, "delete", lambda paths: (_ for _ in ()).throw(DomosensoError("ssh died")))
    with pytest.raises(DomosensoError, match="restore failed") as failed:
        run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    deploy_id = re.search(r"rollback staging (\d{8}T\d{6}Z)", str(failed.value))[1]
    monkeypatch.undo()
    assert run_rollback(home, target, Resources([]).ha(), deploy_id) == deploy_id
    assert target_files(home.target_dir) == {}  # a first deploy: nothing was there, no record either


def test_restored_deploy_is_not_the_default_rollback(tmp_path):
    """A failed deploy that restored itself is done with: the default rollback is the record's deploy."""
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    first = run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    home.write("packages/mine.yaml", "b: 2\n")
    target.check_output = f"{BLUEPRINT_LINE}\n{CLEAN}"
    with pytest.raises(DomosensoError, match="check_config"):
        run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    assert run_rollback(home, target, Resources([]).ha()) == first


def test_prune_is_part_of_the_plan(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    existing = [{"id": "z", "url": "/local/unwanted.js", "type": "module"}]
    kept = deploy.make_plan(home.config_obj(), home.lock, target, existing)
    pruned = deploy.make_plan(home.config_obj(), home.lock, target, existing, prune=True)
    assert ["resource", "unwanted", "/local/unwanted.js"] in deploy.plan_lines(kept)
    assert ["resource", "delete", "/local/unwanted.js"] in deploy.plan_lines(pruned)
    assert kept.hash != pruned.hash
    with pytest.raises(DomosensoError, match="prune"):
        run_apply(home, target, Resources(existing).ha(), kept, prune=True)

    home.declare()
    store = Resources(existing)
    fakes.update(target=target, ha=store.ha())
    assert cli(home, "deploy", "production", "--plan") == 0
    digest = capsys.readouterr().out.splitlines()[-2].removeprefix("hash ")
    assert cli(home, "deploy", "production", "--apply", "--prune-resources", "--confirm", digest) == 1
    assert "FAIL the plan changed" in capsys.readouterr().out
    assert store.urls() == {"z": "/local/unwanted.js"} and target_files(home.target_dir) == {}


def test_noop_deploy_writes_nothing(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    home.declare(targets=("staging",))
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--apply") == 0
    capsys.readouterr()
    files, execs, puts = target_files(home.target_dir), list(target.execs), target.files_put
    backups = sorted((home.target_dir / ".domosenso").iterdir())

    assert cli(home, "deploy", "staging", "--apply") == 0
    out = capsys.readouterr().out.splitlines()
    assert out[-2:] == ["nothing to deploy", "ok"]
    assert target_files(home.target_dir) == files and target.files_put == puts
    assert target.execs == execs and target.restarts == 0
    assert fakes["ha"].calls.count((RESTART_ACTION, {})) == 1
    assert sorted((home.target_dir / ".domosenso").iterdir()) == backups


def test_equal_files_without_a_record_still_write_the_record(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "packages/mine.yaml", "b: 1\n")
    plan = plan_for(home, target)
    assert plan.add == [] and plan.change == []
    deploy_id = run_apply(home, target, Resources([]).ha(), plan)
    assert record(home.target_dir)["deploy_id"] == deploy_id
    assert target.restarts == 0  # only the record changed


def test_target_configuration_yaml_is_never_an_orphan(tmp_path):
    """A broad glob and no repository copy: the target's configuration.yaml is kept, not offered for deletion."""
    home = Home(tmp_path, local=("*.yaml",), unmanaged=())
    home.write("other.yaml", "x: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, "configuration.yaml", "homeassistant: {}\n")
    plan = plan_for(home, target)
    assert plan.orphan == [] and "configuration.yaml" in plan.keep
    with pytest.raises(DomosensoError, match="not an orphan: configuration.yaml"):
        run_apply(home, target, Resources([]).ha(), plan, ["configuration.yaml"])
    run_apply(home, target, Resources([]).ha(), plan)
    assert (home.target_dir / "configuration.yaml").read_text() == "homeassistant: {}\n"


def test_configuration_yaml_dropped_from_the_repository_is_not_removed(tmp_path):
    home = Home(tmp_path)
    home.write("configuration.yaml", "homeassistant: {}\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    assert "configuration.yaml" in record(home.target_dir)["files"]
    (home.config / "configuration.yaml").unlink()
    plan = plan_for(home, target)
    assert plan.remove == [] and plan.orphan == [] and "configuration.yaml" in plan.keep


def test_target_record_corrupted_after_the_plan_stops_before_the_backup(tmp_path):
    home = Home(tmp_path)
    home.write("packages/mine.yaml", "b: 1\n")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    plan = plan_for(home, target)
    target.put({deploy.RECORD: b"{not json"})
    with pytest.raises(DomosensoError, match="target record changed or unreadable: re-run --plan"):
        run_apply(home, target, Resources([]).ha(), plan)
    assert not (home.root / ".domosenso").exists()
    assert set(target_files(home.target_dir)) == {deploy.RECORD}


def test_stale_inventory_blocks_the_plan(tmp_path):
    """packages/domosenso.yaml is derived from the lock: a copy that differs is out of date (SPEC-023)."""
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 1\n")
    home.sync_inventory()
    home.lock.components["ramka"].version = "0.1.2"  # the lock moved, the file did not
    with pytest.raises(DomosensoError, match=r"inventory out of date: packages/domosenso\.yaml: run domosenso render"):
        deploy.make_plan(home.config_obj(), home.lock, FakeTarget(home.target_dir), [])


def test_inventory_with_a_dev_item_is_a_dev_render(tmp_path):
    home = Home(tmp_path)
    home.managed("packages/ramka.yaml", "a: 1\n")
    (home.root / ".domosenso").mkdir()
    (home.root / ".domosenso" / "dev-render.json").write_text(json.dumps(
        {"ramka": {"version": "0.2.0", "commit": "abc-dirty", "released": "2026-10-30", "files": {}, "resources": []}}))
    home.sync_inventory()
    record, _, dirty = deploy._carried(home.config_obj(), home.lock, deploy.dev_render.load(home.root))
    assert inventory.PACKAGE in record and inventory.PACKAGE in dirty


@pytest.mark.parametrize('directory,cid', [('assistant','ramka'), ('assistant-actions','lights'),
                                         ('assistant-actions','awnings'), ('assistant-metadata','workbench')])
def test_assistant_bundle_deploy_remove_and_rollback_preserve_endpoint_storage(tmp_path, directory, cid):
    home = Home(tmp_path)
    path = f'domosenso/{directory}/{cid}.yaml'
    if directory == 'assistant-actions':
        fixture = Path(__file__).parent / 'fixtures/assistant-actions' / f'{cid}.json'
        content = yaml.safe_dump(json.loads(fixture.read_text()))
    elif directory == 'assistant-metadata':
        fixture = Path(__file__).parent / 'fixtures/assistant-metadata-canonical/temperature-humidity.json'
        content = yaml.safe_dump(json.loads(fixture.read_text()))
    else:
        content = 'schema: 1\ncomponent: {id: ramka}\n'
    home.managed(path, content, cid=cid)
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    on_target(target, '.storage/domosenso_frame', '{"mapping":"local"}')
    store = Resources([])
    plan = plan_for(home, target)
    assert path in plan.add and plan.restart
    run_apply(home, target, store.ha(), plan)
    original = (home.target_dir / path).read_bytes()
    home.lock.components[cid].files.pop(f'{CONFIG}/{path}')
    (home.config / path).unlink()
    removal = plan_for(home, target)
    assert path in removal.remove
    deployment = run_apply(home, target, store.ha(), removal)
    assert not (home.target_dir / path).exists()
    run_rollback(home, target, store.ha(), deployment)
    assert (home.target_dir / path).read_bytes() == original
    assert (home.target_dir / '.storage/domosenso_frame').read_text() == '{"mapping":"local"}'


class Counting(FakeTarget):
    """FakeTarget that records each operation the deploy asks for (not the ones an operation is
    built from) and the thread it ran on."""

    OPS = ("hashes", "glob", "read", "read_many", "survey", "put", "delete", "exec", "restart")

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.ops: list[str] = []
        self.threads: set[threading.Thread] = set()
        self._depth = 0

    def __getattribute__(self, name):
        value = super().__getattribute__(name)
        if name not in Counting.OPS:
            return value

        def counted(*args, **kwargs):
            if self._depth == 0:
                self.ops.append(name)
                self.threads.add(threading.current_thread())
            self._depth += 1
            try:
                return value(*args, **kwargs)
            finally:
                self._depth -= 1

        return counted


def _surveyed_home(tmp_path):
    home = Home(tmp_path, local=("packages/*.yaml",), unmanaged=("automations.yaml",))
    home.managed("www/domosenso/ramka/0.1.1/cards/agenda-card.js", "new")
    home.write("packages/mine.yaml", "b: 1\n")
    target = Counting(home.target_dir, check_output=CLEAN)
    on_target(target, "packages/mine.yaml", "b: 0\n")
    on_target(target, "packages/stray.yaml", "c: 1\n")
    on_target(target, "automations.yaml", "[]\n")
    target.ops.clear()
    return home, target


def test_plan_reads_the_target_in_one_call(tmp_path):
    home, target = _surveyed_home(tmp_path)
    plan = plan_for(home, target)
    assert target.ops == ["survey"]
    assert plan.add == [inventory.PACKAGE, "www/domosenso/ramka/0.1.1/cards/agenda-card.js"]
    assert plan.change == ["packages/mine.yaml"]
    assert plan.orphan == ["packages/stray.yaml"]
    assert "automations.yaml" in plan.keep


def test_plan_hashes_the_paths_only_the_record_names_in_a_second_call(tmp_path):
    home, target = _surveyed_home(tmp_path)
    on_target(target, "packages/gone.yaml", "d: 1\n")
    on_target(target, deploy.RECORD, json.dumps({"deploy_id": "20261001T000000Z", "files": {
        "packages/gone.yaml": {"sha256": sha256(b"d: 1\n"), "layer": "local", "component": None},
        "packages/mine.yaml": {"sha256": sha256(b"b: 0\n"), "layer": "local", "component": None},
    }}))
    target.ops.clear()
    plan = plan_for(home, target)
    assert target.ops == ["survey", "hashes"]
    assert plan.remove == ["packages/gone.yaml"]
    assert plan.change == ["packages/mine.yaml"]


def test_apply_backs_up_in_one_read_and_off_the_event_loop(tmp_path):
    home, target = _surveyed_home(tmp_path)
    plan = plan_for(home, target)
    target.ops.clear()
    target.threads.clear()
    run_apply(home, target, Resources([]).ha(), plan, remove_orphans=["packages/stray.yaml"])
    assert target.ops.count("read_many") == 1 and "read" not in target.ops
    assert threading.main_thread() not in target.threads  # the websocket keeps its heartbeat meanwhile
    backup = home.root / ".domosenso" / "deploys" / "staging"
    (deploy_id,) = [d.name for d in backup.iterdir()]
    files = tarfile.open(fileobj=io.BytesIO((backup / deploy_id / "files.tar").read_bytes()))
    assert sorted(files.getnames()) == ["packages/mine.yaml", "packages/stray.yaml"]
    assert files.extractfile("packages/stray.yaml").read() == b"c: 1\n"


def test_a_file_that_vanishes_during_the_backup_stops_the_deploy(tmp_path, monkeypatch):
    home, target = _surveyed_home(tmp_path)
    plan = plan_for(home, target)
    monkeypatch.setattr(FakeTarget, "read_many", lambda self, paths: {p: None for p in paths})
    with pytest.raises(DomosensoError, match="packages/mine.yaml, packages/stray.yaml vanished from the target"):
        run_apply(home, target, Resources([]).ha(), plan, remove_orphans=["packages/stray.yaml"])
    assert (home.target_dir / "packages/mine.yaml").read_text() == "b: 0\n"


def _recorder_home(tmp_path) -> tuple[Home, HomeConfig]:
    """A deploy-test home with a recorder policy (SPEC-071): a git work tree and one rule file."""
    import subprocess
    home = Home(tmp_path)
    subprocess.run(["git", "init", "-q", str(home.root)], check=True)
    (home.root / "rules.yaml").write_text("exclude:\n  entity_globs:\n    - sensor.*_g?_move_energy\n")
    home.sync_inventory()
    config = home.config_obj()
    config.recorder = {"rules": ["rules.yaml"]}
    return home, config


def test_stale_recorder_package_blocks_the_plan(tmp_path):
    from domosenso_cli import recorder
    home, config = _recorder_home(tmp_path)
    with pytest.raises(DomosensoError, match=r"recorder package out of date: run domosenso render"):
        deploy.make_plan(config, home.lock, FakeTarget(home.target_dir), [])
    recorder.write(config, home.lock, force=False)
    (home.root / "rules.yaml").write_text("exclude: {entities: [sensor.other]}\n")
    with pytest.raises(DomosensoError, match=r"recorder package out of date"):
        deploy.make_plan(config, home.lock, FakeTarget(home.target_dir), [])


def test_recorder_package_carried_as_managed(tmp_path):
    from domosenso_cli import recorder
    home, config = _recorder_home(tmp_path)
    recorder.write(config, home.lock, force=False)
    plan = deploy.make_plan(config, home.lock, FakeTarget(home.target_dir), [])
    assert plan.record[recorder.PACKAGE] == {"sha256": sha256((home.config / recorder.PACKAGE).read_bytes()),
                                             "layer": "managed", "component": None}


def test_cli_deployment_assessment(tmp_path, fakes, capsys):
    home = Home(tmp_path)
    home.managed("www/example.js", "export default 0")
    home.declare()
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    fakes.update(target=target, ha=Resources([]).ha())
    assert cli(home, "deploy", "staging", "--apply") == 0
    capsys.readouterr()
    home.managed("www/example.js", "export default 1")
    home.declare()
    before = target_files(home.target_dir)
    digest = plan_hash(capsys, home)

    def result(*args):
        assert cli(home, "deploy", "production", *args, "--json") == 0
        return json.loads(capsys.readouterr().out)["data"][0]["plan"]

    plan = result("--plan")
    assert plan["hash"] == digest and not plan["restart"]
    assert target_files(home.target_dir) == before
    assert plan.get("deployment") == {"class": "UI", "reasons": ["frontend_file"]}
    assert result("--apply", "--confirm", digest) == plan
    assert (home.target_dir / "www/example.js").read_text() == "export default 1"
    assert result("--plan")["deployment"] == {"class": "NONE", "reasons": []}
    assert result("--plan", "--remove-orphans", "unknown")["deployment"]["class"] == "SYSTEM"


@pytest.mark.parametrize("changes,expected", [
    (["www/card.js", "dashboards/main.yaml"], "UI"),
    (["packages/lighting.yaml", "www/card.js"], "CONFIG"),
    (["configuration.yaml"], "CONFIG"),
    (["custom_components/example/manifest.json", "configuration.yaml"], "SYSTEM"),
    (["www/../configuration.yaml"], "SYSTEM"),
    (["www/a%2fb.js"], "SYSTEM"),
    (["www/secret.py"], "SYSTEM"),
    (["dashboards/new.txt"], "SYSTEM"),
    (["other.yaml"], "SYSTEM"),
])
def test_deployment_assessment(changes, expected):
    files = {path: {"layer": "managed"} for path in changes}
    plan = deploy.Plan([], changes, [], [], [], [], deploy.needs_restart(changes), "digest",
                       record=files, recorded=files)
    assert deployment.assess(plan, [])["class"] == expected


@pytest.mark.parametrize("patch", [
    {"dirty": ["www/a.js"]}, {"running_dev": {}}, {"orphan": ["www/b.js"]},
    {"remove": ["www/c.js"]}, {"missing": ["missing"]}, {"unchecked": ["component"]},
    {"requires_ha": ["component"]}, {"ha_unchecked": ["component"]}, {"restart": True},
    {"record": {}},
])
def test_incomplete_or_risky_plan_overrides_ui(patch):
    plan = deploy.Plan(["www/a.js"], [], [], [], [], [], False, "digest", record={"www/a.js": {"layer": "managed"}})
    for key, value in patch.items():
        setattr(plan, key, value)
    assert deployment.assess(plan, [])["class"] == "SYSTEM"


def test_deployment_record_and_resource_scope():
    files = {"www/a.js": {"layer": "managed"}}
    plan = deploy.Plan([], [], [], [], ["www/a.js"], [Action("unwanted", "/other")], False, "digest",
                       record=files)
    assert deployment.assess(plan, []) == {"class": "CONFIG", "reasons": ["record_only"]}
    plan.recorded = files
    assert deployment.assess(plan, [])["class"] == "NONE"
    plan.prune = True
    assert deployment.assess(plan, [])["class"] == "SYSTEM"


@pytest.mark.parametrize("action,expected", [
    (Action("create", "/local/a.js?v=1234"), "UI"),
    (Action("update", "/local/a.js", "1", "/local/a.js?v=old"), "UI"),
    (Action("update", "/local/a.js", "1", "https://example.org/a.js"), "SYSTEM"),
    (Action("update", "/local/a.js", "1", "/local/../a.js"), "SYSTEM"),
    (Action("create", "/local/b.js"), "SYSTEM"),
    (Action("create", "/local/a.js", type="other"), "SYSTEM"),
    (Action("create", "https://example.org/a.js"), "SYSTEM"),
])
def test_resource_assessment(action, expected):
    files = {"www/a.js": {"layer": "managed"}}
    plan = deploy.Plan([], [], [], [], [], [action], False, "digest", record=files, recorded=files)
    assert deployment.assess(plan, [])["class"] == expected


def test_assessment_explains_mixed_plan_once_per_reason():
    paths = ["www/a.js", "www/b.js", "configuration.yaml"]
    plan = deploy.Plan(paths, [], ["www/old.js"], [], [], [], True, "digest", record={p: {"layer": "managed"} for p in paths})
    assert deployment.assess(plan, []) == {
        "class": "SYSTEM", "reasons": ["configuration_file", "file_removal", "frontend_file"],
    }


@pytest.mark.parametrize("layer", ["local", "instance", None])
def test_ui_needs_managed_ownership(layer):
    files = {"www/a.js": {"layer": layer}}
    plan = deploy.Plan(["www/a.js"], [], [], [], [], [], False, "digest", record=files)
    assert deployment.assess(plan, [])["class"] == "SYSTEM"
    plan.add = []
    plan.resources = [Action("create", "/local/a.js")]
    assert deployment.assess(plan, [])["class"] == "SYSTEM"
    plan.recorded = files
    plan.record = {"www/a.js": {"layer": "managed"}}
    plan.resources = [Action("update", "/local/a.js?v=new", "1", "/local/a.js?v=old")]
    assert deployment.assess(plan, [])["class"] == "SYSTEM"


def test_record_only_still_explained_with_incomplete_checks():
    plan = deploy.Plan([], [], [], [], [], [], False, "digest", unchecked=["example"],
                       record={"www/a.js": {"layer": "managed"}})
    assert deployment.assess(plan, []) == {"class": "SYSTEM", "reasons": ["record_only", "target_check"]}


def test_malformed_previous_ownership_requires_review():
    current = {"www/a.js": {"layer": "managed"}}
    old = deploy.parse_record(b'{"files":{"www/a.js":null}}')
    plan = deploy.Plan([], ["www/a.js"], [], [], [], [], False, "digest",
                       record=current, recorded=old["files"])
    assert deployment.assess(plan, [])["class"] == "SYSTEM"


def test_planner_distinguishes_managed_addition_from_untracked_replacement(tmp_path):
    home = Home(tmp_path)
    path = "www/example.js"
    home.managed(path, "export default 1")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    previous = record(home.target_dir)
    del previous["files"][path]
    on_target(target, deploy.RECORD, json.dumps(previous))
    on_target(target, path, "export default 0")
    replacement = plan_for(home, target)
    assert replacement.change == [path] and not replacement.orphan
    assert deployment.assess(replacement, []) == {"class": "SYSTEM", "reasons": ["unverified_file"]}
    (home.target_dir / path).unlink()
    addition = plan_for(home, target)
    assert addition.add == [path]
    assert deployment.assess(addition, []) == {"class": "UI", "reasons": ["frontend_file"]}


def test_new_resource_cannot_adopt_untracked_existing_asset_as_ui():
    plan = deploy.Plan([], [], [], [], ["www/a.js"], [Action("create", "/local/a.js")],
                       False, "digest", record={"www/a.js": {"layer": "managed"}})
    assert deployment.assess(plan, [])["class"] == "SYSTEM"


@pytest.mark.parametrize("intervention", ["manual_edit", "missing_digest", "deleted"])
def test_target_drift_escalates_even_with_managed_ownership(tmp_path, intervention):
    home = Home(tmp_path)
    path = "www/card.js"
    home.managed(path, "export default 1")
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    run_apply(home, target, Resources([]).ha(), plan_for(home, target))
    home.managed(path, "export default 2")
    clean = plan_for(home, target)
    assert deployment.assess(clean, [])["class"] == "UI"
    if intervention == "manual_edit":
        on_target(target, path, "export default 3")
    elif intervention == "deleted":
        (home.target_dir / path).unlink()
    else:
        previous = record(home.target_dir)
        del previous["files"][path]["sha256"]
        on_target(target, deploy.RECORD, json.dumps(previous))
    changed = plan_for(home, target)
    if intervention != "deleted":
        assert changed.hash == clean.hash  # the advisory signal does not change the confirmation contract
    assessment = deployment.assess(changed, [])
    assert assessment["class"] == "SYSTEM"
    assert "target_drift" in assessment["reasons"]


def test_resource_migration_requires_evidence_for_previous_asset(tmp_path):
    home = Home(tmp_path)
    old = "www/v1/card.js"
    home.managed(old, "export default 1")
    component = home.lock.components["ramka"]
    component.resources = ["/local/v1/card.js?v=1"]
    target = FakeTarget(home.target_dir, check_output=CLEAN)
    resources = Resources([])
    run_apply(home, target, resources.ha(), plan_for(home, target))
    (home.target_dir / old).unlink()
    del component.files[f"{CONFIG}/{old}"]
    home.managed("www/v2/card.js", "export default 2")
    component.resources = ["/local/v2/card.js?v=2"]
    plan = plan_for(home, target, resources.items)
    assert not plan.remove and plan.resources[0].old_url == "/local/v1/card.js?v=1"
    assert deployment.assess(plan, [])["class"] == "SYSTEM"
    assert "unverified_resource" in deployment.assess(plan, [])["reasons"]
