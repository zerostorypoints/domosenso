"""`domosenso.yaml`: the home's declaration of its catalog, targets and components."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

from domosenso_cli.catalog import is_url
from domosenso_cli.schema import load_validated

HOME_FILE = "domosenso.yaml"
DEFAULT_LANGS = ["en", "de", "pl"]
SSH_HAOS = "ssh-haos"
# Home Assistant OS names these itself, so a target there does not declare them (SPEC-098).
HAOS_CONTAINER = "homeassistant"
HAOS_CONFIG = "/config"  # inside the container; the host's own path is not used
HAOS_DOCKER = "sudo -n docker"  # a command sent over SSH to the app is not root; its user has passwordless sudo


@dataclass
class Target:
    name: str
    kind: Literal["local-docker", "ssh-docker", "ssh-haos"]
    container: str
    # Where the target's Home Assistant config lives: a Path resolved against the home root for
    # local-docker (a file the tool reads and writes here); for ssh-docker a str, a path on the
    # remote host as written.
    config: str | Path
    url: str
    token_file: Path
    host: str | None = None
    docker: str = "docker"


@dataclass
class ComponentEntry:
    id: str
    inputs: Path
    langs: list[str] = field(default_factory=lambda: list(DEFAULT_LANGS))
    outputs: dict[str, str] = field(default_factory=dict)


@dataclass
class HomeConfig:
    root: Path
    catalog: str
    config_dir: Path
    esphome_dir: Path
    targets: dict[str, Target]
    components: dict[str, ComponentEntry]
    local: list[str] = field(default_factory=list)
    resources: list[dict] = field(default_factory=list)
    unmanaged_on_target: list[str] = field(default_factory=list)
    kiosk_users: list[str] = field(default_factory=list)
    custom_integrations: dict[str, str] = field(default_factory=dict)
    home_inputs: Path | None = None
    id: str | None = None  # names the private folder (SPEC-035)
    recorder: dict | None = None  # the recorder policy (SPEC-071), as written

    def catalog_source(self) -> str | Path:
        """A URL as written; a local path resolved against the home root (`catalog:` may be relative)."""
        if is_url(self.catalog):
            return self.catalog
        return Path(os.path.normpath(self.root / self.catalog))

    @classmethod
    def load(cls, root: Path) -> HomeConfig:
        data = load_validated(root / HOME_FILE, "home")
        targets = {
            name: Target(
                name=name,
                kind=raw["kind"],
                container=HAOS_CONTAINER if raw["kind"] == SSH_HAOS else raw["container"],
                config=_target_config(root, raw),
                url=raw["url"],
                token_file=root / Path(raw["token_file"]).expanduser(),
                host=raw.get("host"),
                docker=HAOS_DOCKER if raw["kind"] == SSH_HAOS else raw.get("docker", "docker"),
            )
            for name, raw in data["targets"].items()
        }
        components = {
            cid: ComponentEntry(
                id=cid,
                inputs=root / raw["inputs"],
                langs=list(raw.get("langs", DEFAULT_LANGS)),
                outputs=dict(raw.get("outputs", {})),
            )
            for cid, raw in data["components"].items()
        }
        return cls(
            root=root,
            catalog=data["catalog"],
            config_dir=root / data["config_dir"],
            esphome_dir=root / data["esphome_dir"],
            targets=targets,
            components=components,
            local=list(data.get("local", [])),
            resources=[dict(r) for r in data.get("resources", [])],
            unmanaged_on_target=list(data.get("unmanaged_on_target", [])),
            kiosk_users=list(data.get("kiosk_users", [])),
            custom_integrations=dict(data.get("custom_integrations", {})),
            home_inputs=root / data["home_inputs"] if "home_inputs" in data else None,
            id=data.get("id"),
            recorder=dict(data["recorder"]) if "recorder" in data else None,
        )


def _target_config(root: Path, raw: dict) -> str | Path:
    if raw["kind"] == SSH_HAOS:
        return HAOS_CONFIG
    if raw["kind"] == "local-docker":
        return Path(os.path.normpath(root / raw["config"]))
    return raw["config"]
