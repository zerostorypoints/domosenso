"""Static evidence for Ramka ES modules. No JS execution or remote imports."""

from __future__ import annotations

import hashlib
import os
import posixpath
import re
import subprocess
from collections import defaultdict
from io import BytesIO

from catalog_check import versioned

from .schema import SCHEMAS

# Only literal static imports, re-exports and the catalog's registerPage idiom.
IMPORT = re.compile(r"""(?m)^\s*(?:import\s*|export\s+)(?:[\w\s,*{}$]+?\s+from\s*)?["']([^"']+)["']""")
NAMED = re.compile(r"""(?m)^[ \t]*import\s*\{([\w$ ,\s]+)\}\s*from\s*["']([^"']+)["']""")
PAGE = re.compile(r"""(?m)^[ \t]*registerPage\(\s*["']([\w-]+)["']\s*,\s*(\w*)""")
ASSET = re.compile(r"www/domosenso/([a-z0-9_-]+)/(\d+\.\d+\.\d+)/(.*)")
SAFE = re.compile(r"www/[a-zA-Z0-9_./-]+\.m?js")


def local(url, parent="www/entry.js"):
    path = re.split("[?#]", url, maxsplit=1)[0]
    if path.startswith("/local/"):
        path = "www/" + path[7:]
    elif path.startswith(("./", "../")):
        path = posixpath.join(posixpath.dirname(parent), path)
    else:
        return None
    path = posixpath.normpath(path)
    return path if SAFE.fullmatch(path) else None


def matches_release(source, installed):
    if source == installed:
        return True
    stamp = re.search(rb"""[?]v=([a-f0-9]{8})["']""", installed)
    return bool(stamp and versioned("card.js", source, stamp[1].decode()) == installed)


def catalog_status(files, paths):
    """Compare only with matching local release tags in the CLI checkout, ignoring cache stamps."""
    root = SCHEMAS.parent
    if not (root / ".git").exists():
        return {}
    queries = {}
    for path in paths:
        if m := ASSET.fullmatch(path):
            cid, version, rel = m.groups()
            queries[path] = f"refs/tags/{cid}/{version}:components/{cid}/{rel}"
    if not queries:
        return {}
    try:
        proc = subprocess.run(
            ["git", "-C", str(root), "cat-file", "--batch"],
            input=("".join(q + "\n" for q in queries.values())).encode(),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            check=True,
            timeout=15,
            env={**os.environ, "GIT_NO_LAZY_FETCH": "1", "GIT_ALLOW_PROTOCOL": ""},
        )
    except (OSError, subprocess.SubprocessError):
        return {}
    stream = BytesIO(proc.stdout)
    result = {}
    for path in queries:
        header = stream.readline().split()
        if len(header) == 3 and header[1] == b"blob":
            raw = stream.read(int(header[2]))
            result[path] = "release" if matches_release(raw, files.raw[path]) else "modified"
            stream.read(1)
    return result


def trace(files, resources):
    optional = set()
    modules, pages, versions = {}, defaultdict(list), defaultdict(set)

    def visit(path):
        if path in modules:
            return
        if path not in files.raw:
            files.unknown.add("missing module " + path)
            return
        raw = files.raw[path]
        text = re.sub(
            r"/\*.*?\*/|`(?:\\.|[^`\\])*`|(?m:^[ \t]*//[^\n]*)", "", raw.decode("utf-8-sig"), flags=re.DOTALL
        )
        children = []
        modules[path] = {
            "sha256": hashlib.sha256(raw).hexdigest(),
            "imports": children,
            "origin": "versioned" if ASSET.fullmatch(path) else "local",
        }
        if m := ASSET.fullmatch(path):
            versions[m[1]].add(m[2])
        for url in IMPORT.findall(text):
            child = local(url, path)
            if child:
                children.append(child)
                visit(child)
            elif re.search(r"\.m?js(?:[?#]|$)", url):
                files.unknown.add("unresolved import in " + path)
        if re.search(r"\bimport\s*\(", text):
            dynamic = re.findall(r"""\bimport\s*\(\s*(?:new URL\(\s*)?["']([^"']+)["']""", text)
            for url in dynamic:
                child = local(url, path)
                if child and child in files.raw:
                    optional.add(child)
            if len(dynamic) != len(re.findall(r"\bimport\s*\(", text)):
                files.unknown.add("computed imports in " + path)
        # A local entry point may register a catalog factory or import its own fork.
        named = {}
        for names, url in NAMED.findall(text):
            child = local(url, path)
            if child in children:
                for name in names.split(","):
                    named[re.split(r"\s+as\s+", name.strip())[-1]] = child
        for key, factory in PAGE.findall(text):
            variant = (
                "climateTrends"
                if factory == "climateTrends"
                else ("standard" if ASSET.fullmatch(path) else "local")
            )
            registration = {"module": path, "variant": variant}
            if factory and factory in named:
                registration["implementation"] = named[factory]
            pages[key].append(registration)

    roots = []
    for row in resources:
        if row.get("type", "module") not in ("module", "js"):
            continue
        path = local(row.get("url") or row.get("url_no_query", ""))
        if path:
            roots.append(path)
            visit(path)
        else:
            files.unknown.add("external or unsupported resource")
    for path, origin in catalog_status(files, modules).items():
        modules[path]["origin"] = origin
    for registrations in pages.values():
        for row in registrations:
            if "implementation" in row:
                row["origin"] = modules.get(row["implementation"], {}).get("origin", "unknown")
    if not roots:
        files.unknown.add("no local resources found")
    return {
        "optional": sorted(optional - set(modules)),
        "resources": roots,
        "modules": modules,
        "pages": dict(pages),
        "versions": {cid: sorted(values) for cid, values in versions.items()},
    }
