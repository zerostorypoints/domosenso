"""Signed-in M1 proof on an isolated fictional HA. Run from the catalog root."""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import hashlib
import json
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from dev_home import Demo, DemoError
from domosenso_install import install, plan
from domosenso_render import render_component

FIXTURE = Path(__file__).with_name("fixtures") / "ramka-air-sources.json"
DUST = "sensor.office_desk_pm"


def output_directory(dest):
    dest.mkdir(mode=0o700, parents=True, exist_ok=False)
    return dest


def local_url(url):
    if urlsplit(url).hostname != "127.0.0.1" or urlsplit(url).scheme != "http":
        raise DemoError("expected a loopback demo")
    return url


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class AirDemo(Demo):
    """Use the normal demo network, configuration, authentication and lifecycle."""

    @property
    def sentinel(self):
        return self.config / "local.txt"

    def generate(self):
        self.ensure(False)
        super().generate()
        fixture = json.loads(FIXTURE.read_text())
        inputs = yaml.safe_load((self.root / "examples/demo-home/inputs/ramka.yaml").read_text())
        inputs["air"] = fixture["air"]
        if self.phase != "candidate":
            for group in inputs["air"]:
                group.pop("station", None)
        inputs["ng"]["screens"] = [{"id": "wall", "placement": "far", "room": "office"}]
        # Replace only the demo's managed Ramka overlay. Use no revision stamps
        # for this comparison so the restored bytes can be checked across commits.
        for path in getattr(self, "managed", []):
            if path.parent == self.config / "dashboards" and path.name.startswith("m1-"):
                path.unlink(missing_ok=True)
        own_files, own = plan(self.root / "components/ramka")
        for _, relative, _ in own_files:
            (self.config / relative).unlink(missing_ok=True)
        installed, urls = install(self.component, self.config)
        stage = self.path / self.phase
        render_component(self.component, inputs, stage)
        self.managed = list(installed)
        for source in stage.glob("*.yaml"):
            dest = self.config / ("packages/ramka.yaml" if source.name == "package.yaml" else "dashboards/" + source.name)
            shutil.copyfile(source, dest)
            self.managed.append(dest)
        config = self.config / "configuration.yaml"
        text = config.read_text()
        resources = "".join(f"    - url: {u}\n      type: module\n" for u in urls)
        for url in own:
            text = text.replace(f"    - url: {url}\n      type: module\n", "")
        text = text.replace("  dashboards:\n", resources + "  dashboards:\n")
        for name in ("ramka-ng", "ramka-start"):
            text += f"    {name}-en:\n      mode: yaml\n      title: {name}\n      filename: dashboards/{name}.en.yaml\n"
        if self.phase == "candidate":
            legacy = [{k: v for k, v in g.items() if k != "station"} for g in inputs["air"]]
            for name, groups in (("m1-legacy", legacy), ("m1-reversed", inputs["air"][::-1])):
                render_component(self.component, dict(inputs, air=groups), stage / name, langs=["en"])
                extra = self.config / "dashboards" / (name + ".yaml")
                shutil.copyfile(stage / name / "ramka-ng.en.yaml", extra)
                self.managed.append(extra)
                text += f"    {name}:\n      mode: yaml\n      title: {name}\n      filename: dashboards/{extra.name}\n"
        config.write_text(text)
        self.managed.append(config)

    def snapshot(self):
        config = (self.config / "configuration.yaml").read_text()
        return {"dashboard": "ramka-ng-en" if "    ramka-ng-en:\n" in config else None,
                "managed_hashes": {str(p.relative_to(self.config)): digest(p) for p in self.managed},
                "local_hashes": {"local.txt": digest(self.sentinel)}}

    def seed(self):
        for eid, state in json.loads(FIXTURE.read_text())["states"].items():
            if eid == DUST:
                for sample in ("31", "unavailable", "31"):
                    self.api("/api/states/" + eid, {"state": sample, "attributes": {"unit_of_measurement": state["unit"]}})
            self.api("/api/states/" + eid, {"state": str(state["value"]), "attributes": {"unit_of_measurement": state["unit"]}})
        for key, value in [("input_select.ramka_ng_wall_ui", "dashboard"), ("input_text.ramka_ng_wall_page", "air/4h")]:
            select = key.startswith("input_select.")
            service = "input_select/select_option" if select else "input_text/set_value"
            self.api("/api/services/" + service, {"entity_id": key, "option" if select else "value": value})
        time.sleep(2)

    def samples(self):
        for _ in range(12):
            data, = self.ws([("history/history_during_period", {"entity_ids": [DUST],
                "start_time": (datetime.now(timezone.utc)-timedelta(hours=4)).isoformat(),
                "minimal_response": True, "no_attributes": True})])
            seen = [r["lu"] for r in data.get(DUST, []) if r["s"] == "31"]
            if seen:
                return seen
            time.sleep(1)
        raise DemoError("Recorder has no synthetic sample")


def viewer(demo):
    user = demo.ws([("config/auth/create", {"name": "M1 viewer", "group_ids": ["system-users"]})])[0]["user"]
    credentials = {"username": "viewer", "password": secrets.token_urlsafe(24)}
    demo.ws([("config/auth_provider/homeassistant/create", {"user_id": user["id"], **credentials})])
    client = local_url(demo.url) + "/"
    flow = demo.api("/auth/login_flow", {"client_id": client, "handler": ["homeassistant", None],
                    "redirect_uri": client + "?auth_callback=1"}, authenticated=False)
    login = demo.api("/auth/login_flow/" + flow["flow_id"], {"client_id": client, **credentials}, authenticated=False)
    request = Request(client + "auth/token", data=urlencode({"grant_type": "authorization_code",
                      "code": login["result"], "client_id": client}).encode())
    with urlopen(request, timeout=10) as response:
        tokens = json.load(response)
    return dict(tokens, hassUrl=demo.url, clientId=client, expires=int(time.time()*1000)+tokens["expires_in"]*1000)


def browser(demo, tokens, out):
    payload = {"tokens": tokens, "phase": demo.phase, "out": str(out)}
    result = subprocess.run(["node", "tests/m1_air_browser.mjs"], input=json.dumps(payload),
                            text=True, cwd=ROOT, stdout=subprocess.PIPE, timeout=150, check=True)
    return json.loads(result.stdout)


def run_demo(base, out, baseline_only):
    rev = subprocess.check_output(["git", "rev-parse", "--verify", "--end-of-options", base + "^{commit}"],
                                  cwd=ROOT, text=True).strip()
    current = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
    if subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT):
        current += "-dirty"
    output_directory(out)
    evidence = []
    with tempfile.TemporaryDirectory(prefix="ramka-m1-") as temp:
        dest = Path(temp).resolve()
        subprocess.run(["git", "archive", "-o", dest/"base.tar", rev, "components/ramka"], cwd=ROOT, check=True)
        with tarfile.open(dest / "base.tar") as archive:
            archive.extractall(dest, filter="data")
        demo = AirDemo(ROOT, "m1-" + secrets.token_hex(5), state_base=dest)
        with demo.locked():
            demo.ensure()
            demo.config.mkdir()
            demo.sentinel.write_text("local")
            try:
                for phase in (["baseline"] if baseline_only else ["baseline", "candidate", "restored"]):
                    demo.phase = phase
                    demo.component = (ROOT if phase == "candidate" else dest) / "components/ramka"
                    print(phase, flush=True)
                    demo.up()
                    local_url(demo.url)
                    if phase == "baseline":
                        tokens = viewer(demo)
                    demo.seed()
                    snapshot = demo.snapshot()
                    sample = demo.samples()
                    states = {s["entity_id"]: s["state"] for s in demo.api("/api/states")}
                    helpers = {k: states[k] for k in ("input_number.ramka_air_co2_raised", "input_number.ramka_air_co2_high")}
                    if phase == "baseline":
                        baseline = snapshot
                        stamp = sample[0]
                        before = helpers
                        automation = next(key for key in states if key.startswith("automation.") and "ramka" not in key)
                        enabled = states[automation]
                    checks = {"Recorder": stamp in sample, "thresholds": before == helpers,
                              "automation": states.get(automation) == enabled, "local": snapshot["local_hashes"] == baseline["local_hashes"]}
                    if phase == "restored":
                        checks["rollback"] = snapshot == baseline
                    if not all(checks.values()):
                        raise DemoError(f"persistence check failed: {checks}")
                    (out / f"{phase}-files.json").write_text(json.dumps(snapshot, indent=2))
                    observed = browser(demo, tokens, out)
                    evidence.append({"case": "signed-in air", "phase": phase, "revision": current if phase == "candidate" else rev,
                                     "expected": "Desk only" if phase == "candidate" else "legacy foreign PM",
                                     "observed": observed, "verdict": "pass", "evidence": checks})
                    (out / "results.json").write_text(json.dumps(evidence, indent=2))
                    demo.down()
            except Exception:
                evidence.append({"case": "signed-in air", "phase": demo.phase, "revision": current,
                                 "expected": "all assertions", "observed": "interrupted", "verdict": "blocked",
                                 "evidence": "see process error"})
                (out / "results.json").write_text(json.dumps(evidence, indent=2))
                raise
            finally:
                demo.reset(demo.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--baseline-only", action="store_true")
    args = parser.parse_args()
    run_demo(args.base, args.out.resolve(), args.baseline_only)
