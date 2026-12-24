"""The signed-in proof can only touch a fresh, owned, local demo."""
import json
from types import SimpleNamespace

import pytest

import m1_air_demo as m1


def test_m1_guarded_demo(tmp_path, monkeypatch):
    demo = m1.AirDemo(m1.ROOT, "m1guard", state_base=tmp_path)
    with pytest.raises(m1.DemoError, match="does not exist"):
        demo.generate()
    demo.ensure()
    demo.marker.unlink()
    with pytest.raises(m1.DemoError, match="marker"):
        demo.generate()
    assert not demo.config.exists()
    with pytest.raises(FileExistsError):
        m1.output_directory(tmp_path)
    with pytest.raises(m1.DemoError, match="loopback"):
        m1.local_url("http://example.invalid:8123")
    monkeypatch.setattr("dev_home.runtime.run", lambda *a, **k: SimpleNamespace(
        returncode=0, stdout=json.dumps([{"Config": {"Labels": {"org.domosenso.dev.identity": "other"}}}])))
    with pytest.raises(m1.DemoError, match="ownership mismatch"):
        demo.inspect()


def test_m1_restore(tmp_path):
    demo = m1.AirDemo(m1.ROOT, "m1render", state_base=tmp_path)
    demo.ensure()
    demo.config.mkdir()
    demo.sentinel.write_text("instance-owned")
    demo.component = m1.ROOT / "components/ramka"
    demo.phase = "baseline"
    demo.generate()
    baseline = demo.snapshot()
    demo.phase = "candidate"
    demo.generate()
    candidate = demo.snapshot()
    assert candidate["dashboard"] == "ramka-ng-en"
    assert candidate["managed_hashes"] != baseline["managed_hashes"]
    demo.phase = "restored"
    demo.generate()
    restored = demo.snapshot()
    assert restored["managed_hashes"] == baseline["managed_hashes"]
    assert restored["local_hashes"] == baseline["local_hashes"]
