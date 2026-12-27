"""The tests that a set of changed files can break, for fast local checks (docs/CHECKS.md).

Read from the sources, not kept as a list: a Python test belongs to a file when it (or a tool it imports)
imports or names it, or names its component; a card test when it reaches the file through its imports or
names it. Before a commit only a component's own tests count; `consumers` adds the tests of other parts that
name the component. A changed file that nothing claims makes the answer None: run everything. CI always does."""
from __future__ import annotations

import ast
from collections import Counter
from pathlib import Path
import re

SPEC = re.compile(r'''(?:from|import)\s*\(?\s*["'](\.{1,2}/[^"']+)["']|["'`](\.{1,2}/[^"'`$?]+\.\w+)["'`]''')
# Read by people and by the checks every commit runs (privacy, links, catalog); no test of a component's own.
TEXT = re.compile(r"(?:docs|[.]ai)/.+[.](?:md|html|png|jpe?g|webp)|components/[\w-]+/(?:README|UPGRADE)[.]md|"
                  r"[.](?:agents|claude)/skills/[\w-]+|(?:AGENTS|CLAUDE|CONTRIBUTING|README)[.]md")
# What every test stands on.
SHARED = re.compile(r"pyproject[.]toml|uv[.]lock|package(-lock)?[.]json|[.]python-version|tests/conftest[.]py|tools/testing/.+|schemas/.+")
# Tests of the whole catalog: they walk every component, device or category and so name none.
ALWAYS = ("tests/test_catalog_content.py", "tests/test_docs.py", "tests/test_agents_check.py", "tests/test_catalog_index.py",
          "tests/test_categories.py", "tests/test_notices.py", "tests/test_install.py")
# What the scopes `docs`, `agents` and `website` of ci_scope.py add, also for a change that mixes them with others.
WITH_TEXT = ("tests/test_release_preflight.py", "tests/test_ramka_render.py::test_settings_dashboard_is_documented",
             "tests/test_ramka_render.py::test_preview_dashboard_is_documented_and_its_card_is_a_resource")
WITH_AGENTS = ("tests/test_agent_workspace.py",)
AGENTS = re.compile(r"(?:.+/)?(?:AGENTS|CLAUDE)[.]md|[.](?:ai/skills|agents|claude)/.+")
# A card test that walks a folder (raw text, raw colours) names no card and imports none.
WALKS = re.compile(r"\breaddir(?:Sync)?\b|\bglob(?:Sync)?\(")
WITH_WEBSITE = ("tests/test_website*.py", "tests/test_publish_release.py", "tests/test_indexnow.py")


def _python_deps(root: Path) -> dict[Path, str]:
    """Each Python test: its text and the text of every tool it reaches through imports."""
    modules = {p.stem: p for p in (root / "tools").glob("*.py")} | {p.stem: p for p in (root / "tests").glob("*.py")}
    modules |= {p.name: p for p in (root / "tools").iterdir() if (p / "__init__.py").is_file()}
    direct = {}
    for path in {*modules.values()}:
        names = set()
        for file in (sorted(path.glob("*.py")) if path.is_dir() else [path]):
            for node in ast.walk(ast.parse(file.read_text())):
                if isinstance(node, ast.Import):
                    names |= {a.name.split(".")[0] for a in node.names}
                elif isinstance(node, ast.ImportFrom):
                    names |= {(node.module or "").split(".")[0], *(a.name for a in node.names if not node.module or node.module == "tools")}
        direct[path] = {modules[n] for n in names if n in modules} - {path}
    out = {}
    for test in sorted((root / "tests").glob("test_*.py")):
        seen, todo = {test}, [test]
        while todo:
            for dep in direct.get(todo.pop(), ()):
                if dep not in seen:
                    seen.add(dep)
                    todo.append(dep)
        out[test] = seen
    return out


def _about(text: str) -> str | None:
    """The component whose files a test names most."""
    named = Counter(re.findall(r"components[/\"', ]+([a-z][\w-]+)", text))
    return named.most_common(1)[0][0] if named else None


def _reach(start: Path, cache: dict) -> set[Path]:
    seen, todo = {start}, [start]
    while todo:
        path = todo.pop()
        if path not in cache:
            cache[path] = set()
            if path.suffix in (".js", ".mjs", ".html", ".ts", ".tsx") and path.is_file():
                for a, b in SPEC.findall(path.read_text(errors="replace")):
                    cache[path].add((path.parent / (a or b)).resolve())
        for dep in cache[path] - seen:
            seen.add(dep)
            todo.append(dep)
    return seen


def affected(paths, root: Path = Path("."), *, consumers: bool = True) -> tuple[list[str], list[str]] | None:
    """(pytest files, node test files) for the changed paths, or None when one of them has no known test."""
    root = root.resolve()
    paths = set(paths)
    changed = {p for p in paths if not TEXT.fullmatch(p) and not p.startswith("website/")}
    python, node = {t for t in ALWAYS if (root / t).is_file()}, set()
    extra = (*(WITH_TEXT if any(map(TEXT.fullmatch, paths)) else ()),
             *(WITH_AGENTS if any(map(AGENTS.fullmatch, paths)) else ()),
             *(WITH_WEBSITE if any(p.startswith("website/") or p == "README.md" for p in paths) else ()))
    python |= {str(t.relative_to(root)) + pattern[len(file):] for pattern in extra for file in [pattern.split("::")[0]]
               for t in root.glob(file)}
    if not changed:
        return sorted(python), []
    if any(SHARED.fullmatch(p) for p in changed):
        return None
    if not (root / "tools").is_dir() or not (root / "tests").is_dir():
        return None
    tests = _python_deps(root)
    sources = {t: t.read_text() for t in tests}
    card_tests = [p for d in ("components", "tools", "packages") for p in (root / d).rglob("*.test.mjs") if "node_modules" not in p.parts]
    cache: dict = {}
    reached = {t: _reach(t, cache) for t in card_tests}
    texts = {t: t.read_text(errors="replace") for t in card_tests}
    for name in changed - set(ALWAYS):
        path, found = root / name, set()
        parts = Path(name).parts
        if path in tests:
            found.add(path)
        if name.endswith(".test.mjs") and path.is_file():
            found.add(path)
        component = parts[1] if parts[0] == "components" and len(parts) > 2 else None
        package = root / "tools" / parts[1] if parts[0] == "tools" and len(parts) > 2 else None
        # A name of its own identifies a file; one such as package.yaml.j2 or component.yaml does not.
        own = component is None and parts[-1] not in ("__init__.py", "README.md", "package.json", "index.js")
        users = set()
        for test, deps in tests.items():
            text = sources[test]
            if path in deps or package in deps or (own and parts[-1] in text):
                found.add(test)
            elif component and (test.stem.startswith(f"test_{component.replace('-', '_')}_") or _about(text) == component):
                found.add(test)
            elif component and re.search(rf"components/{re.escape(component)}\b|[\"']{re.escape(component)}[\"']", text):
                users.add(test)
        for test in card_tests:
            if path in reached[test] or (own or component) and parts[-1] in texts[test] and (
                    own or component in test.relative_to(root).parts):
                found.add(test)
            elif component and component in test.relative_to(root).parts and Path(name).suffix not in (".js", ".mjs"):
                found.add(test)      # a translation, theme or template read by the component's cards
        if consumers or not found:
            found |= users
        # A test that runs anyway says nothing about whether this file is covered.
        if not {str(t.relative_to(root)) for t in found} - set(ALWAYS):
            return None
        if component:
            found |= {t for t in card_tests if component in t.relative_to(root).parts and WALKS.search(texts[t])}
        for test in found:
            (python if test.suffix == ".py" else node).add(str(test.relative_to(root)))
    # One test of a file that runs whole would run twice.
    return sorted(t for t in python if "::" not in t or t.split("::")[0] not in python), sorted(node)


if __name__ == "__main__":
    import sys
    for kind in affected(sys.argv[1:]) or (["every test"],):
        print(*kind, sep="\n")
