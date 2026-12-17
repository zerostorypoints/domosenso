"""Advisory scope of a computed HA deployment (SPEC-092). Never selects a transport."""
from __future__ import annotations

import re

from domosenso_cli.deploy import CONFIGURATION, Plan, needs_restart
from domosenso_cli.resources import LOCAL, Action

STATIC = (".js", ".mjs", ".css", ".json", ".svg", ".jpg", ".jpeg", ".png", ".webp", ".woff", ".woff2")
CONFIG = {CONFIGURATION, "automations.yaml", "scripts.yaml", "scenes.yaml"}


def _safe(path: str) -> bool:
    return all(re.fullmatch(r"[a-zA-Z0-9_-][a-zA-Z0-9_.-]*", part) for part in path.split("/"))


def _local_file(url: str) -> str | None:
    if url.startswith(LOCAL):
        path = url[len(LOCAL):].split("?", 1)[0]
        if _safe(path) and path.endswith((".js", ".mjs", ".css")):
            return "www/" + path
    return None


def _verified(action: Action, plan: Plan) -> bool:
    path = _local_file(action.url)
    if not path or path not in plan.record or action.type not in {"module", "js", "css"}:
        return False
    if action.kind == "create":
        return True
    old = _local_file(action.old_url or "")
    return action.kind == "update" and bool(old and (old in plan.recorded or old in plan.record))


def assess(plan: Plan, remove_orphans: list[str]) -> dict:
    """Report all relevant reasons, including lower-risk work in a mixed plan."""
    system, config, ui = set(), set(), set()
    paths = plan.add + plan.change
    if plan.restart != needs_restart(paths + plan.remove):
        system.add("restart_mismatch")
    if plan.orphan or remove_orphans:
        system.add("orphan")
    if plan.remove:
        system.add("file_removal")
    if plan.dirty or plan.running_dev is not None:
        system.add("dev_render")
    if plan.missing or plan.requires_ha or plan.unchecked or plan.ha_unchecked:
        system.add("target_check")

    for path in paths:
        if path not in plan.record or not _safe(path):
            system.add("unverified_file")
        elif path in CONFIG or (path.startswith("packages/") and path.endswith(".yaml")):
            config.add("configuration_file")
        elif (path.startswith("www/") and path.endswith(STATIC)
              or path.startswith("dashboards/") and path.endswith(".yaml")):
            ui.add("frontend_file")
        else:
            system.add("unknown_file")

    for action in plan.resources:
        if action.kind == "unwanted":
            if plan.prune:
                system.add("resource_removal")
        elif _verified(action, plan):
            ui.add("frontend_resource")
        else:
            system.add("unverified_resource")

    if not (system or config or ui) and plan.record != plan.recorded:
        config.add("record_only")
    scope = "SYSTEM" if system else "CONFIG" if config else "UI" if ui else "NONE"
    return {"class": scope, "reasons": sorted(system | config | ui)}
