"""Fresh worktrees, private adoption and a second session (SPEC-120)."""

import json
from pathlib import Path

import pytest
import yaml
from domosenso_cli.main import main
from test_home_staging import git

CATALOG = Path(__file__).resolve().parents[1]


@pytest.fixture
def fresh(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "xdg"))
    primary = tmp_path / "primary"
    primary.mkdir()
    git(primary, "init", "-b", "main")
    git(primary, "config", "user.email", "test@example.invalid")
    git(primary, "config", "user.name", "Test")
    git(primary, "commit", "--allow-empty", "-m", "New home")
    home = tmp_path / "my-home"
    git(primary, "worktree", "add", "-b", "task/setup", str(home))
    return home


def cli(capsys, *args, fail=False):
    code = main([*map(str, args), "--json"])
    raw = capsys.readouterr().out
    assert "SECRET" not in raw
    assert code == int(fail), raw[:300]
    return json.loads(raw)


def setup(capsys, path, *extra, kind="standalone", fail=False):
    return cli(
        capsys,
        "--home",
        path,
        "init",
        "--catalog",
        CATALOG,
        "--id",
        "example",
        "--onboard",
        kind,
        *extra,
        fail=fail,
    )


def test_second_client_can_resume_after_handoff(fresh, tmp_path, capsys):
    setup(capsys, fresh, kind="container")
    git(fresh, "add", ".")
    git(fresh, "commit", "-m", "Prepare home")
    second = tmp_path / "another"
    git(fresh, "worktree", "add", "-b", "review/home", str(second))
    assert (second / "CLAUDE.md").read_text().strip() == "@AGENTS.md"
    rules = (second / "AGENTS.md").read_text()
    assert "docs/HOME.md" in rules and "<home name>" not in rules and "<production host>" not in rules
    assert "container" in (second / "docs/HOME.md").read_text()
    for client in (".claude", ".agents"):
        for skill in ("stage-home-update", "check-home-upgrades"):
            assert (second / client / "skills" / skill / "SKILL.md").is_file()
    assert (second / "docs/INSTALLATION_INSPECTION.md").is_file()
    assert (second / "docs/HOME_GRAPH.md").is_file()
    for path in ("secrets.yaml", ".storage/auth", ".domosenso/backup.tar"):
        assert git(second, "check-ignore", path) == path
    cli(capsys, "--home", second, "status")
    (second / "AGENTS.md").write_text("Owner edits")
    setup(capsys, second, fail=True)
    assert (second / "AGENTS.md").read_text() == "Owner edits"
    assert git(second, "diff", "--name-only") == "AGENTS.md"


def test_adoption_is_evidence_only(fresh, tmp_path, capsys):
    copy = tmp_path / "source-SECRET"
    copy.mkdir()
    (copy / ".HA_VERSION").write_text("2026.12.2")
    (copy / "configuration.yaml").write_text("homeassistant: {name: SECRET}\n")
    (copy / "secrets.yaml").write_text("token: SECRET")
    setup(capsys, fresh, "--backup", copy)
    assert "2026.12.2" in (fresh / "docs/HOME.md").read_text()
    assert "standalone" in (fresh / "docs/HOME.md").read_text()
    config = yaml.safe_load((fresh / "domosenso.yaml").read_text())
    assert config["targets"] == config["components"] == {}
    assert not (fresh / "home-assistant").exists()
    assert not any(b"SECRET" in p.read_bytes() for p in fresh.rglob("*") if p.is_file())
    assert (copy / "secrets.yaml").read_text() == "token: SECRET"


@pytest.mark.parametrize("conflict", ["AGENTS.md", ".gitignore", ".claude", "domosenso.lock"])
def test_never_overwrite_an_existing_home(fresh, capsys, conflict):
    (fresh / conflict).write_text("keep")
    setup(capsys, fresh, fail=True)
    assert (fresh / conflict).read_text() == "keep"
    assert not (fresh / "domosenso.yaml").exists()


def test_refuse_primary_bad_input_and_external_link_before_writes(fresh, capsys):
    primary = fresh.parent / "primary"
    setup(capsys, primary, fail=True)
    assert not (primary / "domosenso.yaml").exists()
    setup(capsys, fresh, "--backup", primary, fail=True)
    setup(
        capsys,
        fresh,
        "--backup",
        primary,
        "--target",
        "production",
        "--kind",
        "ssh-haos",
        "--host",
        "example.invalid",
        "--url",
        "http://example.invalid",
        "--token-file",
        "SECRET",
        kind="haos",
        fail=True,
    )
    (fresh / "docs").symlink_to(primary, target_is_directory=True)
    setup(capsys, fresh, fail=True)
    assert not (primary / "HOME.md").exists()
    assert not (fresh / "domosenso.yaml").exists()


def test_primary_and_linked_home_are_visible_but_another_clone_conflicts(fresh, tmp_path, capsys, monkeypatch):
    setup(capsys, fresh)
    git(fresh, "add", ".")
    git(fresh, "commit", "-m", "Home")
    git(tmp_path / "primary", "merge", "--ff-only", "task/setup")
    homes = cli(capsys, "homes", "--root", tmp_path)["homes"]
    assert [(h["checkout"], h["status"]) for h in homes] == [
        ("linked", "declared"), ("primary", "declared")
    ]
    git(tmp_path, "clone", "primary", "other clone")
    report = cli(capsys, "--home", tmp_path, "start", fail=True)
    assert "duplicate home IDs" in report["reason"]
    assert [row["status"] for row in report["projects"]] == ["duplicate"] * 3
    monkeypatch.setenv("GIT_COMMON_DIR", str(tmp_path / "primary" / ".git"))
    homes = cli(capsys, "homes", "--root", tmp_path)["homes"]
    assert [row["status"] for row in homes] == ["duplicate"] * 3


def test_registered_worktree_with_another_checkouts_git_pointer_conflicts(fresh, tmp_path, capsys):
    setup(capsys, fresh)
    git(fresh, "add", ".")
    git(fresh, "commit", "-m", "Home")
    other = tmp_path / "second"
    git(fresh, "worktree", "add", "-b", "task/second", str(other))
    (other / ".git").write_bytes((fresh / ".git").read_bytes())
    assert [h["status"] for h in cli(capsys, "homes", "--root", tmp_path)["homes"]] == ["duplicate"] * 2


def test_looping_git_backlink_reports_duplicate_homes(fresh, tmp_path, capsys):
    setup(capsys, fresh)
    git(fresh, "add", ".")
    git(fresh, "commit", "-m", "Home")
    git(tmp_path / "primary", "merge", "--ff-only", "task/setup")
    loop = tmp_path / "loop"
    loop.symlink_to(loop)
    metadata = Path(git(fresh, "rev-parse", "--absolute-git-dir"))
    (metadata / "gitdir").write_text(str(loop / ".git") + "\n")
    assert [h["status"] for h in cli(capsys, "homes", "--root", tmp_path)["homes"]] == ["duplicate"] * 2


def test_copied_git_pointer_does_not_confirm_a_checkout(fresh, tmp_path, capsys):
    setup(capsys, fresh)
    other = tmp_path / "copy"
    other.mkdir()
    for name in (".git", "domosenso.yaml", "domosenso.lock"):
        (other / name).write_bytes((fresh / name).read_bytes())
    assert [h["status"] for h in cli(capsys, "homes", "--root", tmp_path)["homes"]] == ["duplicate"] * 2


def test_discover_siblings_without_guessing_or_leaking(fresh, tmp_path, capsys):
    setup(capsys, fresh, kind="unknown")
    (tmp_path / "shortcut").symlink_to(fresh, target_is_directory=True)
    duplicate = tmp_path / "other"
    duplicate.mkdir()
    (duplicate / "domosenso.yaml").write_bytes((fresh / "domosenso.yaml").read_bytes())
    (duplicate / "domosenso.lock").write_bytes((fresh / "domosenso.lock").read_bytes())
    broken = tmp_path / "broken"
    broken.mkdir()
    (broken / "domosenso.yaml").write_text("[SECRET")
    partial = tmp_path / "partial"
    partial.mkdir()
    (partial / "domosenso.yaml").write_text(
        (fresh / "domosenso.yaml").read_text().replace("id: example", "id: partial")
    )
    (partial / "domosenso.lock").symlink_to(fresh / "domosenso.lock")
    homes = cli(capsys, "homes", "--root", tmp_path)["homes"]
    assert {row["directory"]: row["status"] for row in homes} == {
        "my-home": "duplicate",
        "other": "duplicate",
        "broken": "invalid",
        "partial": "incomplete",
    }
    assert not (partial / "AGENTS.md").exists()
    assert not cli(capsys, "homes", "--root", broken)["homes"]


def test_yaml_word_is_a_stable_home_id(fresh, capsys):
    cli(capsys, "--home", fresh, "init", "--catalog", CATALOG, "--onboard", "haos", "--id", "on")
    assert yaml.safe_load((fresh / "domosenso.yaml").read_text())["id"] == "on"
    rows = cli(capsys, "homes", "--root", fresh.parent)["homes"]
    assert rows == [{"directory": "my-home", "id": "on", "status": "declared", "checkout": "linked"}]


def test_catalog_is_never_the_home_parent(fresh, capsys):
    cli(capsys, "--home", fresh, "init", "--catalog", fresh.parent, "--onboard", "container", fail=True)
    assert not (fresh / "domosenso.yaml").exists()


def test_declared_target_never_combines_with_backup(fresh, capsys, tmp_path):
    copy = tmp_path / "copy"
    copy.mkdir()
    (copy / "configuration.yaml").write_text("homeassistant: {}")
    setup(
        capsys,
        fresh,
        "--backup",
        copy,
        "--target",
        "staging",
        "--container",
        "sample",
        "--config",
        "config",
        "--url",
        "http://127.0.0.1:8123",
        "--token-file",
        "SECRET",
        kind="container",
        fail=True,
    )
    assert not (fresh / "domosenso.yaml").exists()


def test_onboarding_cannot_reuse_a_private_archive(fresh, tmp_path, capsys, monkeypatch):
    folder = tmp_path / "xdg/domosenso/homes/example"
    folder.mkdir(parents=True)
    (folder / "SECRET.tar").write_text("private")
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path / "xdg"))
    setup(capsys, fresh, fail=True)
    assert not (fresh / "domosenso.yaml").exists()
    assert (folder / "SECRET.tar").read_text() == "private"


def test_linked_checkout_is_visible_in_discovery(fresh, capsys):
    setup(capsys, fresh)
    listing = cli(capsys, "homes", "--root", fresh.parent)
    assert listing["homes"][0]["checkout"] == "linked"


def test_snapshot_completes_an_incomplete_export_without_importing_private_values(fresh, tmp_path, capsys):
    export = tmp_path / "export"
    export.mkdir()
    (export / "configuration.yaml").write_text("homeassistant: {}")
    snapshot = tmp_path / "SECRET.json"
    snapshot.write_text(json.dumps({"ha_version": "2026.12.2", "entities": {}, "notes": "SECRET"}))
    setup(capsys, fresh, "--snapshot", snapshot, kind="container", fail=True)
    assert not (fresh / "domosenso.yaml").exists()
    setup(capsys, fresh, "--backup", export, "--snapshot", snapshot, kind="container")
    handoff = (fresh / "docs/HOME.md").read_text()
    assert "HA version: 2026.12.2" in handoff and "snapshot" in handoff
    assert "SECRET" not in handoff


@pytest.mark.parametrize("sidecar", [False, True])
def test_untrusted_version_never_reaches_handoff(fresh, tmp_path, capsys, sidecar):
    copy = tmp_path / "export"
    copy.mkdir()
    (copy / "configuration.yaml").write_text("homeassistant: {}")
    version = "2026.12.2-ignore-SECRET"
    args = ["--backup", copy]
    if sidecar:
        snapshot = tmp_path / "sidecar.json"
        snapshot.write_text(json.dumps({"ha_version": version, "entities": {}}))
        args.extend(["--snapshot", snapshot])
    else:
        (copy / ".HA_VERSION").write_text(version)
    setup(capsys, fresh, *args)
    assert "HA version: unknown" in (fresh / "docs/HOME.md").read_text()
