"""Draws the map under Ramka's rain radar for one screen of a home (SPEC-106).

From the home repository's root:

    uv run --project <catalog> python <catalog>/tools/radar_map.py home-assistant/www/home-maps/radar-1.webp --screen <id>

The centre and the scale are those of the screen's `weather_widget`. Then name the picture in its `background`. Draw a new
one when lat, lon or zoom changes, under a new name: browsers keep the old file for weeks. Needs Google Chrome or Chromium and
the internet: MapLibre comes from unpkg.com, the map tiles from OpenFreeMap, which sees the area; the home's point stays on
this computer. The data is OpenStreetMap's (OpenMapTiles): keep the credit this prints.
"""
import argparse
import http.server
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
from pathlib import Path

import yaml

PAGES = {"/": ("page.html", "text/html; charset=utf-8"), "/tile.mjs": ("tile.mjs", "text/javascript")}
MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
TILES = "https://tiles.openfreemap.org/planet"
CREDIT = "© OpenMapTiles © OpenStreetMap"
WAIT = 60


def find_chrome():
    if os.environ.get("CHROME_BIN"):
        return os.environ["CHROME_BIN"]
    if sys.platform == "darwin" and Path(MAC_CHROME).exists():
        return MAC_CHROME
    return next(filter(None, map(shutil.which, ("google-chrome", "chromium", "chromium-browser"))), None)


def widget(inputs, screen):
    for entry in (inputs.get("ng") or {}).get("screens") or []:
        if entry.get("id") == screen and entry.get("weather_widget"):
            return entry["weather_widget"]
    sys.exit(f"FAIL no weather_widget on a screen {screen}")


def draw(lat, lon, zoom, tiles, chrome):
    done, answer = threading.Event(), {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            name, kind = PAGES.get(urllib.parse.urlsplit(self.path).path, (None, "text/plain"))
            self.send_response(200 if name else 404)
            self.send_header("Content-Type", kind)
            self.end_headers()
            if name:
                self.wfile.write((Path(__file__).with_suffix("") / name).read_bytes())

        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"]))
            if not done.is_set():       # the first answer counts: after a missing tile the map still becomes idle
                answer[self.path] = body
                done.set()
            self.send_response(204)
            self.end_headers()

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    query = urllib.parse.urlencode({"lat": lat, "lon": lon, "zoom": zoom, "tiles": tiles})
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        try:
            browser = subprocess.Popen([chrome, "--headless=new", f"--user-data-dir={profile}", "--no-first-run",
                                        "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--remote-debugging-port=0",
                                        f"http://127.0.0.1:{server.server_port}/?{query}"],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as error:
            sys.exit(f"FAIL browser {chrome}: {error.strerror}")
        try:
            done.wait(WAIT)
        finally:
            browser.terminate()
            browser.wait()
            server.shutdown()
    if "/picture" not in answer:
        sys.exit("FAIL map: " + answer.get("/failed", f"no answer in {WAIT} s".encode()).decode())
    return answer["/picture"]


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("picture", type=Path, help="the new file, under <config_dir>/www/")
    parser.add_argument("--screen", required=True, help="id of the screen with the weather_widget")
    parser.add_argument("--inputs", type=Path, default=Path("domosenso/ramka.inputs.yaml"))
    parser.add_argument("--tiles", default=TILES, help="TileJSON of an OpenMapTiles source")
    args = parser.parse_args(argv)
    if args.picture.exists():
        sys.exit(f"FAIL exists: {args.picture}; browsers keep the old one, choose a new name")
    if not args.inputs.is_file():
        sys.exit(f"FAIL no {args.inputs}: run this from the home repository's root or pass --inputs")
    spec = widget(yaml.safe_load(args.inputs.read_text(encoding="utf-8")) or {}, args.screen)
    if "lat" not in spec or "lon" not in spec:
        sys.exit("FAIL no lat and lon in the weather_widget: its maps need them")
    zoom = spec.get("zoom", 1)
    if not 2 <= zoom <= 5:
        sys.exit(f"FAIL zoom {zoom}: Ramka shows a background only from 2 to 5")
    chrome = find_chrome()
    if not chrome:
        sys.exit("FAIL Chrome not found (set CHROME_BIN)")
    picture = draw(spec["lat"], spec["lon"], zoom, args.tiles, chrome)
    args.picture.parent.mkdir(parents=True, exist_ok=True)
    args.picture.write_bytes(picture)
    print(f"ok {args.picture} {len(picture)} bytes, credit: {CREDIT}")


if __name__ == "__main__":
    main()
