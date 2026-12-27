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


NG_SCOPES = ("ramka-ng", "ramka-ng-ha", "ramka-ng-runner")
NG_CASES = "ambient,header,centre,settings,air,warnings"
NG_RUNNER = {"tools/ramka_ng_browser_check.mjs", "tools/ramka_ng_browser_check.test.mjs",
             "tools/ramka_ng_phone_check.mjs", "tools/ramka_ng_phone_check.test.mjs"}


def ng_companion(path):
    return (path in NG_RUNNER or path == "docs/HOME_STAGING.md" or
            re.fullmatch(r"docs/superpowers/(plans|specs)/[^/]+[.]md|"
                         r"[.]ai/specs/SPEC-[0-9]+-[^/]+[.]md|"
                         r"tests/fixtures/ramka_golden/ramka-settings[.](de|en|pl)[.]yaml", path))


def classify(paths: set[str] | None, versions=frozenset(), *, ng_helpers=False, ng_translations=frozenset()) -> str:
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
            # Do not shorten a runner-only change or a change to a shared/Classic card.
            ng = root + "cards/ng/"
            if any(p.startswith(ng) for p in paths):
                allowed = related | {root + "templates/_ng-app.jinja", root + "templates/package.yaml.j2"}
                if ng_helpers:
                    allowed.add(manifest)
                if all(p in allowed or p in ng_translations or p.startswith(ng) or
                       ng_companion(p) for p in paths):
                    if paths & NG_RUNNER:
                        return "ramka-ng-runner"
                    if ng_helpers or root + "templates/package.yaml.j2" in paths:
                        return "ramka-ng-ha"
                    return "ramka-ng"
                related.update(p for p in paths if ng_companion(p))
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


# The selector also runs before dependency installation. Match the existing literal
# one-line entity format only. Everything else, including a changed option, stays full.
NG_ENTITY = re.compile(
    r'    - [\{]id: "input_(?:text|select|boolean)[.]<prefix>_ng_<s>_[a-z_,{}]+", '
    r'stability: stable(?:, options: \[[a-z_, ]+\])?, note: "[^"\\]*"\}'
)


def ng_helper_delta(path, comparisons):
    added = bumped = False
    for args in comparisons:
        patch = git("diff", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color",
                    "--unified=1000000", *args, "--", path).splitlines()
        if not patch:
            continue
        if len(patch) < 6 or not patch[1].endswith(" 100644") or not patch[4].startswith("@@ -1,"):
            return False
        provides = entities = False
        versions, removed, inserted = {}, set(), set()
        for line in patch[5:]:
            sign, body = line[:1], line[1:]
            if sign == " ":
                if body and not body.startswith((" ", "#")):
                    provides = body.split("#")[0].rstrip() == "provides:"
                    entities = False
                if body.startswith("  ") and not body.startswith("   "):
                    entities = provides and body == "  entities:"
            elif sign in ("+", "-") and re.fullmatch(r"version: [0-9]+[.][0-9]+[.][0-9]+", body):
                if sign in versions:
                    return False
                versions[sign] = tuple(map(int, body.split()[1].split(".")))
            elif entities and sign in ("+", "-") and NG_ENTITY.fullmatch(body):
                (inserted if sign == "+" else removed).add(body.split(", note: ")[0])
            else:
                return False
        if versions and (len(versions) != 2 or versions["+"] <= versions["-"]):
            return False
        if not removed <= inserted:
            return False
        added |= bool(inserted - removed)
        bumped |= bool(versions)
    return added and bumped


def ng_translation(path, comparisons):
    # Inspect both committed snapshots, the index and the actual file. A staged
    # change to Classic text must not disappear behind an unstaged correction.
    if not re.fullmatch(r"components/ramka/translations/(de|en|pl)[.]json", path):
        return False
    file = Path(path)
    if not file.is_file() or file.is_symlink():
        return False
    current = json.loads(file.read_text())
    if not isinstance(current, dict) or not isinstance(current.pop("ng", None), dict):
        return False
    refs = ["HEAD", ""]
    if len(comparisons) == 3:
        refs.append(comparisons[0][0])
    for ref in refs:
        previous = json.loads(git("show", f"{ref}:{path}"))
        if not isinstance(previous, dict) or not isinstance(previous.pop("ng", None), dict) or previous != current:
            return False
    return True


def event_base(env):
    """The commit an Actions event compares with, contained in the checkout; None for a full run."""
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
    return base


def comparison(env, *, commit=False):
    try:
        if env.get("GITHUB_ACTIONS") == "true":
            base = event_base(env)
            if base is None:
                return None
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
        manifest = "components/ramka/component.yaml"
        helpers = manifest in paths - versions and ng_helper_delta(manifest, comparisons)
        translations = {p for p in paths if p.startswith("components/ramka/translations/") and
                        ng_translation(p, comparisons)}
    except (OSError, ValueError, subprocess.CalledProcessError):
        return "full", None
    scope = classify(paths, versions, ng_helpers=helpers, ng_translations=translations)
    return ("local" if commit and scope == "full" else scope), paths


def verified_push(env):
    # A main push can repeat the PR's full run. Use the release verifier itself:
    # it checks the merged PR association, tree, app IDs and latest conclusions.
    if (env.get("GITHUB_ACTIONS") != "true" or env.get("GITHUB_EVENT_NAME") != "push" or
            env.get("GITHUB_REF") != "refs/heads/main"):
        return False
    from release import ReleaseError, parse_required_checks, verify_ci
    try:
        head = git("rev-parse", "HEAD").strip()
        if head != env.get("GITHUB_SHA"):
            return False
        verify_ci(Path.cwd(), head, parse_required_checks(["framework=15368", "website=15368"]))
    except (ReleaseError, OSError, ValueError, subprocess.CalledProcessError):
        return False
    return True


def browser_input(path):
    """Whether a file can change the browser check's result: what its pages may read, or the check itself."""
    try:
        line = re.search(r"^export const SERVED = /(.+)/;$", Path("tools/ramka_ng_browser_check.mjs").read_text(), re.M)
        served = re.compile(line[1].replace("\\/", "/"))
    except (OSError, TypeError, re.error):
        return True
    return bool(served.match(path) or path.startswith("tools/ramka_ng_") or
                path in {"tools/ci_scope.py", "tools/release.py", ".github/workflows/check.yml"})


def proven_browser(env):
    """The commit of main whose full run already checked these very pages, or None.

    Its files that the browser check reads are the same as here, so its result is this one's too, and the full
    proof stays true. The nightly run and a run by hand check them afresh."""
    from release import ReleaseError, github_json, parse_required_checks, verify_ci
    try:
        if env.get("GITHUB_ACTIONS") != "true" or (base := event_base(env)) is None:
            return None
        same = []
        for sha in git("rev-list", "--first-parent", "-n", "10", base).split():
            if any(map(browser_input, filter(None, git("diff", "--no-renames", "--name-only", "-z", sha, "HEAD").split("\0")))):
                break
            same.append(sha)
        # Any doubt about these pages on any of the commits means a fresh run: a browser job that ever failed there
        # (the nightly one, a new Chrome; a later run that reused a result would hide it), or a check still running.
        for sha in same:
            pages = github_json(Path.cwd(), f"repos/{env['GITHUB_REPOSITORY']}/commits/{sha}/check-runs?filter=all&per_page=100",
                                paginate=True)
            runs = [r for page in pages for r in page["check_runs"] if (r.get("app") or {}).get("id") == 15368]
            browser = [r for r in runs if r["name"] == "browser"]
            last = max((r for r in runs if r["name"] == "framework"), key=lambda r: r["id"], default=None)
            if any(r["status"] != "completed" or r["conclusion"] != "success" for r in [*browser, *([last] if last else [])]):
                return None
        for sha in same:
            try:
                verify_ci(Path.cwd(), sha, parse_required_checks(["framework=15368", "website=15368"]))
                return sha
            except ReleaseError:
                continue      # a merge with a short run has no full proof; the one before it may
    except (ReleaseError, OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        pass
    return None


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
    if scope not in ("full", "ramka", "ramka-air", *NG_SCOPES):
        print(f"No browser checks for {scope}")
        return
    cases = {"ramka-ng": NG_CASES, "ramka-ng-ha": NG_CASES, "ramka-air": AIR_CASES}.get(scope)
    only = ["--only", cases] if cases else []
    with tempfile.TemporaryDirectory() as shots:
        run("node", "tools/ramka_ng_browser_check.mjs", "--out", shots, *only)
        run("node", "tools/ramka_ng_phone_check.mjs", "--out", shots, *(["--only", "page-air"] if scope == "ramka-air" else []))


def check_affected(scope, paths, *, commit):
    """On a developer's machine: the tests the change can break. The whole set runs once, in CI."""
    from affected_tests import affected
    chosen = affected(paths, consumers=not commit)
    if chosen is None:
        print("A changed file is not tied to certain tests: running all fast checks", flush=True)
        run("tools/check-all.sh", "--local", env=dict(os.environ, CHECK_COMPONENT="", CHECK_FAIL_FAST="1"))
    else:
        python, node = chosen
        print(f"Affected tests: {len(python)} Python files, {len(node)} card files", flush=True)
        run("uv", "run", "tools/agents_check.py")
        # A shared tool selects most of the suite: that waits its turn like the whole of it.
        turn = ["python3", "tools/queue_run.py", "--"] if len(python) > 40 else []
        run(*turn, "uv", "run", "pytest", "-q", "-n", "auto", "--maxprocesses", "8", *python)
        if node:
            run("node", "--test", "--test-reporter=dot", *node)
        run("uv", "run", "tools/catalog_check.py", "--strict")
        if not commit:
            run("uv", "run", "tools/export_website.py", "--check")
    if any(map(website_input, paths)):
        check_web_edits()
    print(f"partial checks passed ({scope}); not run here: containers and browser"
          + ("" if commit else ". CI runs the full set on the pull request"))


def check(scope, paths=(), *, commit=False, part=None):
    print(f"Check scope: {scope}" + (" (local edits)" if commit else ""), flush=True)
    if scope == "verified-push":
        print("Using full CI evidence for this main tree. No new proof issued.")
        return
    if part == "browser":
        return browser_checks(scope)
    if part == "containers" and scope not in ("full", *NG_SCOPES, *COMPONENTS):
        print(f"No container checks for {scope}")
        return
    if not commit and os.getenv("GITHUB_ACTIONS") != "true" and (paths is None or any(
            p.startswith("components/") for p in paths)):
        hold_file = Path(".github/release-hold")
        lines = hold_file.read_text().splitlines() if hold_file.exists() else []
        holds = [arg for line in lines
                 if (name := line.split("#")[0].strip()) for arg in ("--hold", name)]
        base = [] if paths is None else ["--changed-since", "origin/main"]
        run("uv", "run", "tools/release_preflight.py", *base, *holds)
    if part is None and os.getenv("GITHUB_ACTIONS") != "true" and paths is not None and scope not in ("docs", "agents", "website"):
        return check_affected(scope, paths, commit=commit)
    if scope in ("version", "ramka-air"):
        run("tools/check-all.sh", "--local", env=dict(os.environ, CHECK_COMPONENT="", CHECK_FAIL_FAST="1"))
        print(f"partial checks passed ({scope})")
        return
    if scope in ("full", *NG_SCOPES, *COMPONENTS):
        env = dict(os.environ, CHECK_COMPONENT="" if scope == "full" else scope, CHECK_FAIL_FAST="1")
        if os.getenv("GITHUB_ACTIONS") != "true" and (paths is None or any(map(website_input, paths))):
            check_website()
            # As in Actions the website was checked separately. Do not build it twice.
            env["CI"] = "true"
        args = [f"--ci-{part}"] if part else []
        run("tools/check-all.sh", *args, env=env)
        return
    from affected_tests import WITH_AGENTS, WITH_TEXT
    tests = ["tests/test_docs.py", "tests/test_catalog_content.py", "tests/test_agents_check.py",
             "tests/test_ci_scope.py"]
    if scope == "website":
        tests.extend(str(path) for path in sorted(Path("tests").glob("test_website*.py")))
        tests.extend(["tests/test_publish_release.py", "tests/test_indexnow.py"])
    if scope == "docs":
        tests.extend(WITH_TEXT)
    if scope == "agents":
        tests.extend(WITH_AGENTS)
    run("uv", "run", "tools/agents_check.py")
    run("uv", "run", "pytest", "-q", *tests)
    run("uv", "run", "tools/catalog_check.py", "--strict")
    run("uv", "run", "tools/export_website.py", "--check")
    if scope == "website" and os.getenv("GITHUB_ACTIONS") != "true":
        check_web_edits()      # CI builds the site and runs its browser tests
    print(f"partial checks passed ({scope})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", action="store_true", help="print the selected scope (and locally the affected tests) without running it")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--commit", action="store_true", help="check current local edits against HEAD, without deployment tests")
    mode.add_argument("--full", action="store_true", help="select the full catalog and website checks locally")
    mode.add_argument("--ci-part", choices=("catalog", "containers", "browser"), help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.ci_part and (os.getenv("GITHUB_ACTIONS") != "true" or os.getenv("GITHUB_JOB") != args.ci_part):
        parser.error("--ci-part requires the matching Actions job")
    try:
        scope, paths = ("full", None) if args.full else select_scope(os.environ, commit=args.commit)
    except ValueError as error:
        parser.error(str(error))
    if args.plan:
        print(scope)
        if os.getenv("GITHUB_ACTIONS") != "true" and paths is not None:
            from affected_tests import affected
            chosen = affected(paths, consumers=not args.commit)
            print("every fast check" if chosen is None else "\n".join([*chosen[0], *chosen[1]]))
    else:
        proven = None
        if paths is None:
            from queue_run import acquire
            turn = acquire("ci_scope.py --full")      # noqa: F841, open until this process ends
        try:
            if args.ci_part and scope == "full" and paths and verified_push(os.environ):
                scope = "verified-push"
            elif args.ci_part == "browser" and scope == "full" and paths and (sha := proven_browser(os.environ)):
                proven = sha
            if args.ci_part:
                os.environ.pop("GH_TOKEN", None)
            if proven:
                print(f"Check scope: {scope}\nThe browser check's files are those of {proven}, whose full run passed: its result stands.")
            else:
                check(scope, paths, commit=args.commit, part=args.ci_part)
            if os.getenv("GITHUB_ACTIONS") == "true":
                tree = git("rev-parse", "HEAD^{tree}").strip()
                with open(os.environ["GITHUB_OUTPUT"], "a") as output:
                    print(f"scope={scope}\ntree={tree}", file=output)
        except subprocess.CalledProcessError as error:
            sys.exit(error.returncode)
