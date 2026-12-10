"""tools/release_preflight.py: release.py's refusals, found before a merge, on a throwaway git repository."""
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

import release_preflight

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@localhost"]


def git(repo: Path, *args: str) -> str:
    return subprocess.run([*GIT, *args], cwd=repo, check=True, capture_output=True, text=True).stdout.strip()


def manifest(version: str, provides: str = "sensor.radio_level") -> str:
    return (
        f"id: radio\nversion: {version}\nsummary: A radio\n"
        f"inputs: {{}}\nprovides:\n  entities:\n    - id: {provides}\nartifacts: {{}}\n"
    )


def write(repo: Path, version: str, provides: str = "sensor.radio_level", upgrade: str | None = None) -> None:
    (repo / "components" / "radio" / "component.yaml").write_text(manifest(version, provides))
    if upgrade is not None:
        (repo / "components" / "radio" / "UPGRADE.md").write_text(upgrade)
    git(repo, "add", ".")
    git(repo, "commit", "-q", "-m", f"radio {version}")


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    (tmp_path / "components" / "radio").mkdir(parents=True)
    git(tmp_path, "init", "-q", "-b", "main")
    write(tmp_path, "1.0.0")
    git(tmp_path, "tag", "-a", "radio/1.0.0", "-m", "radio 1.0.0")
    return tmp_path


def test_unchanged_contract_under_the_tagged_version_passes(repo):
    write(repo, "1.0.0", upgrade="# radio\n")
    assert release_preflight.problems(repo, "radio") == []


def test_never_tagged_component_passes(tmp_path):
    (tmp_path / "components" / "radio").mkdir(parents=True)
    git(tmp_path, "init", "-q", "-b", "main")
    write(tmp_path, "0.1.0")
    assert release_preflight.problems(tmp_path, "radio") == []


def test_contract_change_under_the_tagged_version_is_refused(repo):
    write(repo, "1.0.0", provides="sensor.radio_volume")
    assert release_preflight.problems(repo, "radio") == [
        "the contract changed since radio/1.0.0, but the version is still 1.0.0: raise it"]


def test_raised_version_needs_a_heading_release_py_recognises(repo):
    # The heading of zerostorypoints/domosenso#303: a colon right after the version.
    write(repo, "1.1.0", provides="sensor.radio_volume", upgrade="# radio\n\n## 1.1.0: volume\n")
    [reason] = release_preflight.problems(repo, "radio")
    assert "add a '## 1.1.0' heading" in reason
    write(repo, "1.1.0", provides="sensor.radio_volume", upgrade="# radio\n\n## 1.1.0 (2026-11-15): volume\n")
    assert release_preflight.problems(repo, "radio") == []


def test_version_below_the_newest_tag_is_refused(repo):
    write(repo, "0.9.0")
    assert release_preflight.problems(repo, "radio") == ["version 0.9.0 is lower than the newest tag radio/1.0.0"]


def test_unreleased_heading_of_a_tagged_version_is_refused(repo):
    write(repo, "1.0.0", upgrade="# radio\n\n## 1.0.0 (unreleased): first\n")
    [reason] = release_preflight.problems(repo, "radio")
    assert reason.startswith("UPGRADE.md calls 1.0.0 unreleased, but radio/1.0.0 is tagged")
    write(repo, "1.1.0", upgrade="# radio\n\n## 1.1.0 (unreleased): next\n\n## 1.0.0 (2026-11-02): first\n")
    assert release_preflight.problems(repo, "radio") == []


def test_changed_since_checks_only_the_touched_components(repo, capsys):
    (repo / "components" / "tuner").mkdir()
    (repo / "components" / "tuner" / "component.yaml").write_text(manifest("1.0.0").replace("radio", "tuner"))
    git(repo, "add", ".")
    git(repo, "commit", "-q", "-m", "tuner")
    git(repo, "tag", "-a", "tuner/1.0.0", "-m", "tuner 1.0.0")
    base = git(repo, "rev-parse", "HEAD")
    write(repo, "1.0.0", provides="sensor.radio_volume")  # radio refused, tuner untouched
    assert release_preflight.main(["--root", str(repo), "--changed-since", base]) == 1
    out = capsys.readouterr().out
    assert "FAIL radio:" in out and "tuner" not in out
    assert release_preflight.main(["--root", str(repo), "--changed-since", base, "--hold", "radio"]) == 0


# --- the notice kinds against the newest tag (SPEC-076) ---

DEMO = Path(__file__).resolve().parent / "fixtures/catalog/components/demo-sensor"
DEMO_UPGRADE = "# demo-sensor\n\n## 0.2.0\n\n- demo-sensor.co2_high is an activity now.\n"


def release_repo(tmp_path: Path, tag: bool = True) -> Path:
    """The demo component committed under tmp_path (and tagged demo-sensor/0.1.0)."""
    shutil.copytree(DEMO, tmp_path / "components/demo-sensor")
    git(tmp_path, "init", "-q", "-b", "main")
    git(tmp_path, "add", ".")
    git(tmp_path, "commit", "-q", "-m", "demo-sensor 0.1.0")
    if tag:
        git(tmp_path, "tag", "-a", "demo-sensor/0.1.0", "-m", "demo-sensor 0.1.0")
    return tmp_path


def edit_notices(repo: Path, change=None, version: str | None = None, upgrade: str | None = None) -> None:
    """Edit the demo's co2_high kind, its version and its UPGRADE.md in the working tree."""
    component = repo / "components/demo-sensor"
    if change:
        data = yaml.safe_load((component / "notices.yaml").read_text())
        change(next(k for k in data["kinds"] if k["id"] == "demo-sensor.co2_high"))
        (component / "notices.yaml").write_text(yaml.safe_dump(data, sort_keys=False))
    if version:
        text = (component / "component.yaml").read_text()
        (component / "component.yaml").write_text(text.replace("version: 0.1.0", f"version: {version}", 1))
    if upgrade is not None:
        (component / "UPGRADE.md").write_text(upgrade)


def edit_manifest(repo: Path, change) -> None:
    path = repo / "components/demo-sensor/component.yaml"
    data = yaml.safe_load(path.read_text())
    change(data)
    path.write_text(yaml.safe_dump(data, sort_keys=False))


def class_changed(kind: dict) -> None:
    kind["class"] = "activity"


def release_ready(kind: dict) -> None:
    class_changed(kind)
    kind["revision"] = 2


def test_a_breaking_change_without_revision_and_upgrade_note_blocks_the_release(tmp_path):
    repo = release_repo(tmp_path)
    edit_notices(repo, class_changed)
    out = release_preflight.problems(repo, "demo-sensor")
    assert any("demo-sensor.co2_high" in p and "revision" in p for p in out)
    assert any("demo-sensor.co2_high" in p and "UPGRADE.md" in p for p in out)
    assert any("demo-sensor.co2_high" in p and "version" in p for p in out)


def test_the_same_change_with_revision_2_version_bump_and_note_passes(tmp_path):
    repo = release_repo(tmp_path)
    edit_notices(repo, release_ready, version="0.2.0", upgrade=DEMO_UPGRADE)
    assert release_preflight.problems(repo, "demo-sensor") == []


def test_a_kind_named_only_under_an_older_heading_is_refused(tmp_path):
    repo = release_repo(tmp_path)
    edit_notices(repo, release_ready, version="0.2.0",
                 upgrade="# demo-sensor\n\n## 0.2.0\n\n- something else.\n\n## 0.1.0\n\n- demo-sensor.co2_high first.\n")
    out = release_preflight.problems(repo, "demo-sensor")
    assert any("demo-sensor.co2_high" in p and "under '## 0.2.0'" in p for p in out)


def test_without_the_heading_of_the_version_the_note_is_refused(tmp_path):
    repo = release_repo(tmp_path)
    edit_notices(repo, release_ready, version="0.2.0", upgrade="# demo-sensor\n\n## 0.1.0\n\n- demo-sensor.co2_high.\n")
    assert any("add a '## 0.2.0' heading" in p for p in release_preflight.problems(repo, "demo-sensor"))


def test_a_version_with_two_headings_takes_both_sections(tmp_path):
    repo = release_repo(tmp_path)
    edit_notices(repo, release_ready, version="0.2.0",
                 upgrade="## 0.2.0 (2026-12-10): a\n\n- other.\n\n## 0.2.0 (2026-12-10): b\n\n- demo-sensor.co2_high.\n")
    assert release_preflight.problems(repo, "demo-sensor") == []


@pytest.mark.parametrize("named, refused", [
    ("demo-sensor.co2", True),            # a shorter id does not satisfy the longer
    ("demo-sensor.co2_high_x", True),     # a longer id does not satisfy the shorter
    ("`demo-sensor.co2_high`.", False),   # quoted and at the end of a sentence
])
def test_a_kind_is_named_as_a_whole_token(tmp_path, named, refused):
    repo = release_repo(tmp_path)
    edit_notices(repo, release_ready, version="0.2.0", upgrade=f"## 0.2.0\n\n- {named}\n")
    assert bool(release_preflight.problems(repo, "demo-sensor")) is refused


def test_a_removed_kind_needs_a_version_bump_and_a_note_but_no_revision(tmp_path):
    repo = release_repo(tmp_path)
    path = repo / "components/demo-sensor/notices.yaml"
    data = yaml.safe_load(path.read_text())
    data["kinds"] = [k for k in data["kinds"] if k["id"] != "demo-sensor.co2_high"]
    path.write_text(yaml.safe_dump(data, sort_keys=False))
    out = release_preflight.problems(repo, "demo-sensor")
    assert any("demo-sensor.co2_high" in p and "version" in p for p in out)
    assert any("demo-sensor.co2_high" in p and "UPGRADE.md" in p for p in out)
    assert not any("revision" in p for p in out)


def test_a_harmless_change_to_a_kind_passes(tmp_path):
    repo = release_repo(tmp_path)
    edit_notices(repo, lambda k: k["reasons"].append("stuffy"))
    assert release_preflight.problems(repo, "demo-sensor") == []


def test_a_component_never_released_has_nothing_to_compare(tmp_path):
    repo = release_repo(tmp_path, tag=False)
    edit_notices(repo, class_changed)
    assert release_preflight.problems(repo, "demo-sensor") == []


def test_a_tag_without_notices_has_nothing_to_compare(tmp_path):
    repo = release_repo(tmp_path, tag=False)
    component = repo / "components/demo-sensor"
    edit_manifest(repo, lambda m: m.pop("notices"))
    (component / "notices.yaml").rename(repo / "notices.yaml.bak")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "no notices yet")
    git(repo, "tag", "-a", "demo-sensor/0.1.0", "-m", "demo-sensor 0.1.0")
    edit_manifest(repo, lambda m: m.update(notices={"version": 1, "definition": "notices.yaml"}))
    (repo / "notices.yaml.bak").rename(component / "notices.yaml")
    edit_notices(repo, class_changed)
    assert release_preflight.problems(repo, "demo-sensor") == []


def test_a_component_that_drops_its_notices_has_removed_every_kind(tmp_path):
    repo = release_repo(tmp_path)
    edit_manifest(repo, lambda m: m.pop("notices"))
    assert any("demo-sensor.co2_high" in p for p in release_preflight.problems(repo, "demo-sensor"))


def test_a_definition_path_that_moved_since_the_tag_is_compared_at_each_end(tmp_path):
    repo = release_repo(tmp_path)
    component = repo / "components/demo-sensor"
    (component / "notices.yaml").rename(component / "kinds.yaml")
    edit_manifest(repo, lambda m: m["notices"].update(definition="kinds.yaml"))
    assert release_preflight.problems(repo, "demo-sensor") == []   # same kinds, new path
    path = component / "kinds.yaml"
    data = yaml.safe_load(path.read_text())
    next(k for k in data["kinds"] if k["id"] == "demo-sensor.co2_high")["class"] = "activity"
    path.write_text(yaml.safe_dump(data, sort_keys=False))
    assert any("demo-sensor.co2_high" in p and "class" in p for p in release_preflight.problems(repo, "demo-sensor"))


def test_a_tag_whose_notices_file_cannot_be_read_is_reported(tmp_path):
    repo = release_repo(tmp_path, tag=False)
    edit_manifest(repo, lambda m: m["notices"].update(definition="missing.yaml"))
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "a manifest naming a file that is not there")
    git(repo, "tag", "-a", "demo-sensor/0.1.0", "-m", "demo-sensor 0.1.0")
    [reason] = release_preflight.problems(repo, "demo-sensor")
    assert "demo-sensor/0.1.0" in reason and "components/demo-sensor/missing.yaml" in reason and "notices.definition" in reason


@pytest.mark.parametrize("break_tag", [
    lambda data: data["kinds"][0].pop("stability"),
    lambda data: data["kinds"][0].pop("revision"),
    lambda data: data.update(kinds="not a list"),
])
def test_notices_at_the_tag_that_do_not_match_the_schema_are_reported_naming_the_tag(tmp_path, break_tag):
    repo = release_repo(tmp_path, tag=False)
    path = repo / "components/demo-sensor/notices.yaml"
    data = yaml.safe_load(path.read_text())
    break_tag(data)
    path.write_text(yaml.safe_dump(data, sort_keys=False))
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "a kind the schema refuses")
    git(repo, "tag", "-a", "demo-sensor/0.1.0", "-m", "demo-sensor 0.1.0")
    path.write_text((DEMO / "notices.yaml").read_text())
    edit_notices(repo, class_changed)
    [reason] = release_preflight.problems(repo, "demo-sensor")
    assert "demo-sensor/0.1.0" in reason and "not valid" in reason


def test_a_tag_whose_manifest_names_notices_as_a_string_is_reported(tmp_path):
    repo = release_repo(tmp_path, tag=False)
    edit_manifest(repo, lambda m: m.update(notices="notices.yaml"))
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", "notices as a string")
    git(repo, "tag", "-a", "demo-sensor/0.1.0", "-m", "demo-sensor 0.1.0")
    edit_manifest(repo, lambda m: m.update(notices={"version": 1, "definition": "notices.yaml"}))
    [reason] = release_preflight.problems(repo, "demo-sensor")
    assert "demo-sensor/0.1.0" in reason and "not a mapping" in reason and "None" not in reason
