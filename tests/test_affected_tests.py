"""Which tests a change selects for the fast local checks (tools/affected_tests.py)."""
from pathlib import Path

import pytest

from affected_tests import affected

ROOT = Path(__file__).resolve().parents[1]


def pick(*paths, **kw):
    return affected(paths, ROOT, **kw)


def test_a_component_selects_its_own_tests_and_before_a_pr_its_consumers():
    own, _ = pick("components/energy/templates/package.yaml.j2", consumers=False)
    everyone, _ = pick("components/energy/templates/package.yaml.j2")
    assert "tests/test_energy_render.py" in own and "tests/test_ramka_ng.py" not in own
    assert set(own) < set(everyone) and "tests/test_ramka_ng.py" in everyone


def test_a_test_belongs_to_the_component_it_names_most():
    own, _ = pick("components/live-sound/component.yaml", consumers=False)
    assert "tests/test_live_analysis_service.py" in own


def test_a_card_selects_every_card_test_that_imports_it():
    _, node = pick("components/ramka/cards/lib/i18n.js", consumers=False)
    assert "components/ramka/cards/ng/ramka-app.test.mjs" in node
    _, node = pick("components/energy/cards/energy-now-card.js", consumers=False)
    assert node and all("ramka/cards/ng/pages/air" not in t for t in node)


def test_a_tool_selects_tests_that_reach_it_through_other_tools():
    python, _ = pick("tools/domosenso_render.py")
    assert "tests/test_energy_render.py" in python
    python, _ = pick("tools/domosenso_cli/deploy.py")
    assert "tests/test_cli_deploy.py" in python


def test_text_and_changed_tests():
    assert "tests/test_catalog_content.py" in pick(".ai/specs/SPEC-001-any.md")[0]
    assert pick("docs/notes.md")[1] == []
    assert "tests/test_timers.py" in pick("tests/test_timers.py")[0]


@pytest.mark.parametrize("path", ["pyproject.toml", "package.json", ".python-version", "schemas/component.schema.json",
                                  "tests/conftest.py", "tools/no-test-names-this.bin"])
def test_what_every_test_stands_on_or_none_names_runs_everything(path):
    # The name is put together here, or this very file would name it.
    assert pick(path.replace("no-test-names-this", "no-test-" + "names-it")) is None
    assert pick("docs/notes.md", path.replace("no-test-names-this", "no-test-" + "names-it")) is None


@pytest.mark.parametrize("path", ["devices/m5stack-atom-lite.yaml", "components/weather/component.yaml", "categories/other.yaml"])
def test_tests_that_walk_the_whole_catalog_are_never_left_out(path):
    chosen = pick(path, consumers=False)
    assert chosen is None or {"tests/test_catalog_index.py", "tests/test_categories.py", "tests/test_notices.py"} <= set(chosen[0])


def test_mixed_changes_keep_the_tests_of_their_text_and_website_parts():
    python, _ = pick("components/energy/cards/energy-now-card.js", "website/content/publication.json", "docs/CHECKS.md")
    assert {"tests/test_energy_render.py", "tests/test_website_export.py", "tests/test_release_preflight.py"} <= set(python)


def test_a_deleted_file_nothing_names_runs_everything():
    assert pick("components/" + "gone/cards/x.js") is None      # whole, the name would stand in this file


@pytest.mark.parametrize("card,walks", [
    ("components/energy/cards/energy-now-card.js", ["components/energy/cards/no-literals.test.mjs"]),
    ("components/ramka/cards/ng/pages/settings.js", ["components/ramka/cards/no-literals.test.mjs", "components/ramka/cards/ng/no-raw-style.test.mjs",
                                                     "components/ramka/cards/ng/design/look.test.mjs"]),
    ("components/pocket/cards/pocket-app.js", ["components/pocket/cards/no-cut.test.mjs"])])
def test_card_tests_that_walk_their_folder_run_for_every_card_in_it(card, walks):
    assert set(walks) <= set(pick(card, consumers=False)[1])


def test_text_beside_a_tool_keeps_the_tests_of_the_docs_and_agents_scopes():
    python, _ = pick("components/ramka/README.md", "AGENTS.md", "tools/queue_run.py")
    assert "tests/test_agent_workspace.py" in python and any(t.startswith("tests/test_ramka_render.py") for t in python)
    python, _ = pick("components/ramka/README.md", "components/ramka/templates/package.yaml.j2")
    assert "tests/test_ramka_render.py" in python and not any("::" in t for t in python)
