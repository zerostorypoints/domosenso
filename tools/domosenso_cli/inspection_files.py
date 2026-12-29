"""Small, bounded, read-only view of HA files. No extraction, HA startup or template evaluation."""

from __future__ import annotations

import json
import re
import tarfile
from pathlib import PurePosixPath

import yaml

from .errors import DomosensoError

MAX_FILE = 32 * 1024**2
MAX_TOTAL = 128 * 1024**2


def wanted(name):
    p = PurePosixPath(name)
    if p.is_absolute() or ".." in p.parts or p.name.startswith("._") or p.name == "secrets.yaml":
        return False
    return (
        name in (".HA_VERSION", ".storage/core.entity_registry", ".storage/core.device_registry")
        or name.startswith(".storage/lovelace")
        or name.startswith("www/")
        and name.endswith((".js", ".mjs"))
        or re.fullmatch(r"custom_components/[a-z_0-9]+/manifest.json", name)
        or name.endswith((".yaml", ".yml"))
        and not name.startswith(("custom_components/", "blueprints/"))
    )


class Loader(yaml.SafeLoader):
    pass


def reference(loader, tag, node):
    if tag in (
        "include",
        "include_dir_named",
        "include_dir_merge_named",
        "include_dir_list",
        "include_dir_merge_list",
    ):
        return (tag, loader.construct_scalar(node))
    return None  # !secret, !env_var and other HA constructors stay opaque


Loader.add_multi_constructor("!", reference)


class Files:
    def __init__(self, path):
        self.raw = {}
        self.unknown = set()
        self.size = 0
        self.nodes_left = 250000
        self.text_left = MAX_TOTAL
        self.meta = {}
        if path.is_dir():
            for f in path.rglob("*"):
                name = f.relative_to(path).as_posix()
                if (
                    wanted(name)
                    and not f.is_symlink()
                    and f.is_file()
                    and f.resolve().is_relative_to(path.resolve())
                ):
                    self.add(name, f.stat().st_size, f.read_bytes)
        else:
            with tarfile.open(path, mode="r|*") as archive:
                self.scan(archive, outer=True)
        if "configuration.yaml" not in self.raw:
            raise DomosensoError("no configuration.yaml in the HA config root")

    def add(self, name, size, read):
        self.size += size
        if name in self.raw or size > MAX_FILE or self.size > MAX_TOTAL or len(self.raw) >= 30000:
            raise DomosensoError("duplicate or oversized inspection input")
        self.raw[name] = read()

    def scan(self, archive, outer=False):
        for m in archive:
            if not m.isfile():
                continue
            name = PurePosixPath(m.name).as_posix()
            if outer and name == "backup.json":
                if m.size > MAX_FILE:
                    raise DomosensoError("invalid backup metadata")
                self.meta = json.load(archive.extractfile(m))
                if self.meta.get("protected"):
                    raise DomosensoError("use an already decrypted local HA copy")
            elif outer and name in ("homeassistant.tar.gz", "homeassistant.tar"):
                with tarfile.open(fileobj=archive.extractfile(m), mode="r|*") as inner:
                    self.scan(inner)
            else:
                name = name.removeprefix("data/").removeprefix("config/")
                if wanted(name):
                    self.add(name, m.size, lambda entry=m: archive.extractfile(entry).read())

    def storage(self, key):
        return json.loads(self.raw.get(".storage/" + key, b"{}")).get("data", {})

    def yaml(self, name, parents=()):
        if name in parents or len(parents) > 24:
            raise DomosensoError("recursive configuration include")
        if name not in self.raw:
            self.unknown.add("missing include")
            return {}
        root = yaml.load(self.raw[name], Loader=Loader)
        seen = set()

        def resolve(v):
            self.nodes_left -= 1
            if isinstance(v, str):
                self.text_left -= len(v)
            if self.nodes_left < 0 or self.text_left < 0:
                raise DomosensoError("oversized expanded YAML")
            if isinstance(v, (list, dict)):
                if id(v) in seen:
                    raise DomosensoError("recursive YAML alias")
                seen.add(id(v))
                if isinstance(v, dict):
                    for key in v:
                        v[key] = resolve(v[key])
                else:
                    for i, item in enumerate(v):
                        v[i] = resolve(item)
                seen.remove(id(v))
            elif isinstance(v, tuple):
                kind, path = v
                target = str(PurePosixPath(name).parent / path)
                if kind == "include":
                    return self.yaml(target, (*parents, name))
                items = [
                    (PurePosixPath(k).stem, self.yaml(k, (*parents, name)))
                    for k in sorted(self.raw)
                    if k.startswith(target + "/") and k.endswith(".yaml")
                ]
                if not items:
                    self.unknown.add("empty or missing include directory")
                if kind == "include_dir_named":
                    return dict(items)
                if kind == "include_dir_merge_named":
                    return {k: val for _, doc in items for k, val in (doc or {}).items()}
                if kind == "include_dir_merge_list":
                    return [val for _, doc in items for val in (doc or [])]
                return [doc for _, doc in items]
            return v

        return resolve(root) or {}
