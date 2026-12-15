"""Internal check selection shared by Actions and local contributors. Run from the catalog root."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

COMPONENTS = ("lights", "plants", "ramka")


def website_input(path):
    # website/src/lib/install.test.ts checks the commands in the root README.
    return path.startswith("website/") or path == "README.md"


AIR_VIEW = re.compile(
    r"components/ramka/cards/ng/(?:pages/(?:ambient-)?air|"
    r"widgets/(?:air-(?:data|chart|readings|rooms|far)|co2-bars))(?:\.js|\.test\.mjs)"
)
AIR_CASES = "header-ambient-air,header-ambient-overview,header-dash-air,header-dash-home,air-overview,ambient-short"


def classify(paths: set[str] | None, versions=frozenset()) -> str:
    # Only shorten checks for a homogeneous, known set of paths. A move includes both sides.
    if not paths or any("\n" in p or "\r" in p for p in paths):
        return "full"
    if all(website_input(p) for p in paths):
        return "website"
    if all((p.startswith("docs/") and p.endswith(".md")) or
           (p.startswith("docs/design/") and p.endswith((".html", ".png", ".jpg", ".jpeg", ".webp"))) or
           re.fullmatch(r"components/[\w-]+/(README|UPGRADE)\.md", p) or
           p == "CONTRIBUTING.md" for p in paths):
        return "docs"
    if all(p in {"AGENTS.md", "CLAUDE.md", "tests/test_agents_check.py"} or
           re.fullmatch(r"\.ai/skills/[\w-]+/SKILL\.md|\.(agents|claude)/skills/[\w-]+", p)
           for p in paths):
        return "agents"
    for name in COMPONENTS:
        root = f"components/{name}/"
        sources = tuple(root + folder for folder in ("templates/", "cards/", "themes/", "translations/"))
        related = {root + "README.md", root + "UPGRADE.md"}
        manifest = root + "component.yaml"
        if manifest in versions:
            related.add(manifest)
            if paths <= related:
                return "version"
        if name == "ramka" and paths - related and all(AIR_VIEW.fullmatch(p) for p in paths - related):
            return "ramka-air"
        related.add(f"tests/test_{name}_render.py")
        if name == "ramka":
            related.update({"tests/test_ramka_home.py", "tests/test_ramka_ng.py", "tests/test_ramka_shell.py",
                            "tests/test_ramka_strip_palette.py"})
        if any(p.startswith(sources) for p in paths) and all(
            p.startswith(sources) or p in related for p in paths
        ):
            return name
    return "full"


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.PIPE).decode("utf-8")


def version_only(path, comparisons):
    # Inspect every delta independently. A staged contract edit may have been
    # undone in the worktree. Reject additions, modes, moves and extra hunks.
    changed = False
    for args in comparisons:
        patch = git("diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color",
                    "--unified=0", *args, "--", path).split("\n")
        if patch == [""]:
            continue
        if (len(patch) != 8 or not patch[1].endswith(" 100644") or
                not re.fullmatch(r"-version: [0-9]+\.[0-9]+\.[0-9]+", patch[5]) or
                not re.fullmatch(r"\+version: [0-9]+\.[0-9]+\.[0-9]+", patch[6])):
            return False
        before, after = (tuple(map(int, line.split()[1].split("."))) for line in patch[5:7])
        if after <= before:
            return False
        changed = True
    return changed


def comparison(env, *, commit=False):
    try:
        if env.get("GITHUB_ACTIONS") == "true":
            event = env["GITHUB_EVENT_NAME"]
            payload = json.loads(Path(env["GITHUB_EVENT_PATH"]).read_text())
            if event == "pull_request":
                base = payload["pull_request"]["base"]["sha"]
            elif event == "merge_group":
                base = payload["merge_group"]["base_sha"]
            elif event == "push":
                base = payload["before"]
            else:
                return None
            if not re.fullmatch("[0-9a-f]{40}", base):
                return None
            # Actions checks out the PR merge, the merge group or the pushed commit.
            git("merge-base", "--is-ancestor", base, "HEAD")
        elif not commit:
            base = git("merge-base", "origin/main", "HEAD").strip()
        # Include committed, staged, unstaged and untracked changes. Keep both sides of
        # renames and changes later reverted in the worktree. Preserve literal filenames.
        paths = set()
        comparisons = [("--cached", "HEAD"), ()]
        if not commit:
            comparisons.insert(0, (base, "HEAD"))
        for args in comparisons:
            paths.update(git("diff", "--no-renames", "--name-only", "-z", *args, "--").split("\0"))
        paths.update(git("ls-files", "-z", "--others", "--exclude-standard").split("\0"))
        return paths - {""}, comparisons
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        return None


def select_scope(env, *, commit=False):
    if commit and env.get("GITHUB_ACTIONS") == "true":
        raise ValueError("--commit is for local use only")
    data = comparison(env, commit=commit)
    if data is None:
        return "full", None
    paths, comparisons = data
    try:
        manifests = {f"components/{name}/component.yaml" for name in COMPONENTS}
        versions = {p for p in paths & manifests if version_only(p, comparisons)}
    except (OSError, ValueError, subprocess.CalledProcessError):
        return "full", None
    scope = classify(paths, versions)
    return ("local" if commit and scope == "full" else scope), paths


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def check_web_edits():
    for args in (["run", "lint"], ["run", "typecheck"], ["test", "--", "--runInBand"]):
        run("npm", *args, cwd="website")


def check_website():
    for args in (["ci"], ["run", "lint"], ["run", "typecheck"], ["test", "--", "--runInBand"],
                 ["run", "build"], ["run", "e2e"]):
        run("npm", *args, cwd="website", env=dict(os.environ, NEXT_PUBLIC_GOOGLE_ANALYTICS_ID="G-DOMOTEST01"))


def browser_checks(scope):
    if scope not in ("full", "ramka", "ramka-air"):
        print(f"No browser checks for {scope}")
        return
    only = ["--only", AIR_CASES] if scope == "ramka-air" else []
    with tempfile.TemporaryDirectory() as shots:
        run("node", "tools/ramka_ng_browser_check.mjs", "--out", shots, *only)


def check(scope, paths=(), *, commit=False, part=None):
    print(f"Check scope: {scope}" + (" (local edits)" if commit else ""), flush=True)
    if part == "browser":
        return browser_checks(scope)
    if scope in ("version", "local") or (scope == "ramka-air" and not commit):
        run("tools/check-all.sh", "--local", env=dict(os.environ, CHECK_COMPONENT="", CHECK_FAIL_FAST="1"))
        if scope == "ramka-air" and part is None:
            browser_checks(scope)
        if commit and any(map(website_input, paths)):
            check_web_edits()
        print(f"partial checks passed ({scope})")
        return
    if commit and scope in (*COMPONENTS, "ramka-air"):
        name = scope.split("-")[0]
        run("uv", "run", "tools/agents_check.py")
        tests = ["tests/test_catalog_content.py", "tests/test_ci_scope.py"]
        if scope != "ramka-air":
            tests += sorted(map(str, Path("tests").glob(f"test_{name}_*.py")))
            if name == "ramka":
                tests.append("tests/test_assistant_bindings.py")
        run("uv", "run", "pytest", "-q", "-n", "auto", *tests)
        if name == "ramka":
            run("node", "--test", "components/ramka/**/*.test.mjs")
        run("uv", "run", "tools/catalog_check.py", "--strict")
        print(f"partial checks passed ({scope} edits)")
        return
    if scope in ("full", *COMPONENTS):
        env = dict(os.environ, CHECK_COMPONENT="" if scope == "full" else scope, CHECK_FAIL_FAST="1")
        if os.getenv("GITHUB_ACTIONS") != "true" and (paths is None or any(map(website_input, paths))):
            check_website()
            # As in Actions the website was checked separately. Do not build it twice.
            env["CI"] = "true"
        args = ["--ci-catalog"] if part == "catalog" else []
        run("tools/check-all.sh", *args, env=env)
        return
    tests = ["tests/test_docs.py", "tests/test_catalog_content.py", "tests/test_agents_check.py",
             "tests/test_ci_scope.py"]
    if scope == "website":
        tests.extend(str(path) for path in sorted(Path("tests").glob("test_website*.py")))
        tests.extend(["tests/test_publish_release.py", "tests/test_indexnow.py"])
    if scope == "docs":
        tests.extend([
            "tests/test_release_preflight.py",
            "tests/test_ramka_render.py::test_settings_dashboard_is_documented",
            "tests/test_ramka_render.py::test_preview_dashboard_is_documented_and_its_card_is_a_resource",
        ])
    if scope == "agents":
        tests.append("tests/test_agent_workspace.py")
    run("uv", "run", "tools/agents_check.py")
    run("uv", "run", "pytest", "-q", *tests)
    run("uv", "run", "tools/catalog_check.py", "--strict")
    run("uv", "run", "tools/export_website.py", "--check")
    if scope == "website" and os.getenv("GITHUB_ACTIONS") != "true":
        if commit:
            check_web_edits()
        else:
            check_website()
    print(f"partial checks passed ({scope})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true", help="print the selected scope without running it")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--commit", action="store_true", help="check current local edits against HEAD, without deployment tests")
    mode.add_argument("--full", action="store_true", help="select the full catalog and website checks locally")
    mode.add_argument("--ci-part", choices=("catalog", "browser"), help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.ci_part and (os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("GITHUB_JOB") != args.ci_part):
        parser.error("--ci-part requires the matching Actions job")
    try:
        scope, paths = ("full", None) if args.full else select_scope(os.environ, commit=args.commit)
    except ValueError as error:
        parser.error(str(error))
    if args.plan:
        print(scope)
    else:
        try:
            check(scope, paths, commit=args.commit, part=args.ci_part)
            if os.getenv("GITHUB_ACTIONS") == "true":
                tree = git("rev-parse", "HEAD^{tree}").strip()
                with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                    print(f"scope={scope}\ntree={tree}", file=output)
        except subprocess.CalledProcessError as error:
            sys.exit(error.returncode)
