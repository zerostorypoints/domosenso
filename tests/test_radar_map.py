"""The map under Ramka's rain radar (tools/radar_map.py). A script stands in for Chrome: no browser, no network."""
import stat
import sys

import pytest

import radar_map

INPUTS = """
ng:
  screens:
    - {id: desk, placement: near}
    - id: wall
      weather_widget: {city: Central, views: [radar], lat: 48.14, lon: 11.58, zoom: %s}
"""


@pytest.fixture
def home(tmp_path):
    def build(zoom=2.5):
        (tmp_path / "ramka.inputs.yaml").write_text(INPUTS % zoom)
        return tmp_path
    return build


def browser(tmp_path, monkeypatch, *answers):
    """A stand-in for Chrome that opens the page and posts `answers` back."""
    script = tmp_path / "chrome"
    script.write_text(f"""#!{sys.executable}
import sys, time, urllib.request
from urllib.parse import urlsplit
page = sys.argv[-1]
assert b"wholeTile" in urllib.request.urlopen(page).read()
for path, body in {answers!r}:
    urllib.request.urlopen("http://" + urlsplit(page).netloc + path, data=body).read()
time.sleep(30)
""")
    script.chmod(script.stat().st_mode | stat.S_IXUSR)
    monkeypatch.setenv("CHROME_BIN", str(script))


def run(home, screen="wall", name="www/radar-1.webp"):
    radar_map.main([str(home / name), "--screen", screen, "--inputs", str(home / "ramka.inputs.yaml")])
    return home / name


def test_writes_the_picture_and_names_the_credit(home, tmp_path, monkeypatch, capsys):
    browser(tmp_path, monkeypatch, ("/picture", b"RIFF"))
    assert run(home()).read_bytes() == b"RIFF"
    assert radar_map.CREDIT in capsys.readouterr().out


def test_a_missing_tile_leaves_no_picture(home, tmp_path, monkeypatch):
    browser(tmp_path, monkeypatch, ("/failed", b"tile 8/1/2: 404"), ("/picture", b"RIFF"))
    with pytest.raises(SystemExit, match="FAIL map: tile 8/1/2: 404"):
        run(home())
    assert not (tmp_path / "www").exists()


def test_never_overwrites_a_picture(home):
    place = home()
    (place / "radar-1.webp").write_bytes(b"old")
    with pytest.raises(SystemExit, match="FAIL exists"):
        run(place, name="radar-1.webp")
    assert (place / "radar-1.webp").read_bytes() == b"old"


@pytest.mark.parametrize("zoom", [1, 5.5])
def test_refuses_a_scale_at_which_ramka_ignores_the_picture(home, zoom):
    with pytest.raises(SystemExit, match=f"FAIL zoom {zoom}"):
        run(home(zoom))


@pytest.mark.parametrize("screen", ["desk", "hall"])
def test_refuses_a_screen_without_the_widget(home, screen):
    with pytest.raises(SystemExit, match=f"FAIL no weather_widget on a screen {screen}"):
        run(home(), screen=screen)


def test_a_browser_that_does_not_start_is_a_failure_line(home, monkeypatch):
    monkeypatch.setenv("CHROME_BIN", "/nope/chrome")
    with pytest.raises(SystemExit, match="FAIL browser /nope/chrome"):
        run(home())
