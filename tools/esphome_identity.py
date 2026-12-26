#!/usr/bin/env python3
"""Compare the entities of two ESPHome builds before a flash.

    esphome config old.yaml > /tmp/old.txt; esphome config new.yaml > /tmp/new.txt
    python tools/esphome_identity.py /tmp/old.txt /tmp/new.txt

Home Assistant knows an ESPHome entity by its board, its kind, its name and the id of the device it
belongs to. If one of the last three changes, its history stays behind, or, where two devices have
entities of the same name, can go to the other one. The same happens if they stay but the entity reads
something else: another meter on the bus, another register, another unit.

Prints `gone`, `new` and `changed` for every difference and ends with `ok` or `FAIL <reason>`. Not
compared: filters, lambdas and rates. A resolved configuration holds passwords: nothing else of it is printed.
"""
from __future__ import annotations

import sys
from pathlib import Path

import yaml


class _Loader(yaml.SafeLoader):
    """ESPHome's own tags (!lambda, !secret) as plain values."""


def _plain(loader, suffix, node):
    if isinstance(node, yaml.ScalarNode):
        return loader.construct_scalar(node)
    return loader.construct_sequence(node, True) if isinstance(node, yaml.SequenceNode) else loader.construct_mapping(node, True)


_Loader.add_multi_constructor("!", _plain)


# What an entity reads: a change of one of these puts other numbers into the same history.
READS = ("address", "register_type", "value_type", "unit_of_measurement", "device_class", "state_class")


def identities(config: dict) -> set[tuple[str, str, str]]:
    """(kind, device id, name) of every entity and device; the device id is empty for the board itself."""
    return set(entities(config))


def entities(config: dict) -> dict[tuple[str, str, str], dict[str, str]]:
    """What each identity reads: `meter`, its address on the bus, and the fields of READS."""
    found = {("device", str(d["id"]), str(d["name"])): {} for d in (config.get("esphome") or {}).get("devices") or []}
    buses = {str(c.get("id")): c.get("address") for c in config.get("modbus_controller") or [] if isinstance(c, dict)}

    def walk(kind, node):
        if isinstance(node, list):
            for item in node:
                walk(kind, item)
        elif isinstance(node, dict):
            # Every entity of a resolved configuration has this key, also one inside a platform (wifi_info).
            if "disabled_by_default" in node and node.get("name") and not node.get("internal"):
                reads = {"meter": buses.get(str(node.get("modbus_controller_id"))), **{k: node.get(k) for k in READS}}
                found[(kind, str(node.get("device_id") or ""), str(node["name"]))] = {
                    k: "none" if v in (None, "") else str(v) for k, v in reads.items()}
            for value in node.values():
                walk(kind, value)

    for kind, node in config.items():
        walk(str(kind), node)
    return found


def _read(path: str) -> tuple[str, dict[tuple[str, str, str], dict[str, str]]]:
    text = Path(path).read_text(encoding="utf-8").replace("\x1b[8m", "").replace("\x1b[28m", "")
    lines = [line for line in text.splitlines() if not line.startswith(("INFO ", "WARNING ", "DEBUG "))]
    try:
        config = yaml.load("\n".join(lines), Loader=_Loader)
    except yaml.YAMLError:
        config = None  # its message quotes the file, which holds passwords
    if not isinstance(config, dict):
        return "", {}
    return str((config.get("esphome") or {}).get("name")), entities(config)


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: esphome_identity.py <old resolved config> <new resolved config>", file=sys.stderr)
        return 2
    (old_board, old), (new_board, new) = map(_read, argv)
    for path, found in zip(argv, (old, new)):
        if not any(kind != "device" for kind, _, _ in found):
            print(f"FAIL no entities in {path}: is it the output of `esphome config`?")
            return 1
    changes = [f"changed board: name {old_board} -> {new_board}"] if old_board != new_board else []
    changes += [f"{word} {kind} {device or '-'} {name}" for word, keys in (("gone", old.keys() - new.keys()), ("new", new.keys() - old.keys()))
                for kind, device, name in sorted(keys)]
    for key in sorted(old.keys() & new.keys()):
        kind, device, name = key
        changes += [f"changed {kind} {device or '-'} {name}: {k} {v} -> {new[key][k]}" for k, v in old[key].items() if new[key][k] != v]
    for line in changes:
        print(line)
    print(f"FAIL {len(changes)} differences" if changes else "ok")
    return 1 if changes else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
