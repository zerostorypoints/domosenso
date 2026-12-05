"""SPEC-064 Amendment 1: screen-host's agent opens the chosen content in the kiosk's browser through
Chromium's DevTools endpoint (components/screen-host/host/screen_agent/browser.py)."""
import asyncio
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import websockets

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "components" / "screen-host" / "host"))
from screen_agent.browser import Browser, content_path, read_kiosk_url, target_url

BASE = "http://ha.local:8123"
HOME = "http://ha.local:8123/screen-host-test/0?kiosk"


# --- the decision -------------------------------------------------------------------------------

def test_a_path_opens_under_the_page_base():
    assert target_url("/media-screen/0", f"{BASE}/screen-host-test/0?kiosk", BASE, HOME, False) == f"{BASE}/media-screen/0"


def test_a_path_already_shown_is_left_alone():
    assert target_url("/media-screen/0", f"{BASE}/media-screen/0", BASE, HOME, True) is None


def test_another_view_of_the_same_dashboard_is_left_alone():
    # a person tapped to another view of the chosen dashboard
    assert target_url("/dashboard-ramka", f"{BASE}/dashboard-ramka/plants", BASE, HOME, True) is None


def test_a_query_in_the_path_is_kept_but_not_compared():
    assert target_url("/media-screen/0?kiosk", f"{BASE}/media-screen/0", BASE, HOME, True) is None
    assert target_url("/media-screen/0?kiosk", "about:blank", BASE, HOME, True) == f"{BASE}/media-screen/0?kiosk"


def test_a_similar_prefix_is_not_the_same_dashboard():
    assert target_url("/media-screen", f"{BASE}/media-screen-settings/0", BASE, HOME, True) == f"{BASE}/media-screen"


def test_none_after_a_content_goes_home():
    assert target_url(None, f"{BASE}/media-screen/0", BASE, HOME, True) == HOME


def test_none_from_the_start_changes_nothing():
    assert target_url(None, "https://example.org/", BASE, HOME, False) is None


def test_none_without_a_kiosk_url_changes_nothing():
    assert target_url(None, f"{BASE}/media-screen/0", BASE, None, True) is None


def test_none_when_home_is_already_shown_changes_nothing():
    assert target_url(None, HOME, BASE, HOME, True) is None


def test_unknown_current_page_opens_the_path():
    assert target_url("/media-screen/0", None, BASE, HOME, False) == f"{BASE}/media-screen/0"


def test_page_base_with_a_trailing_slash():
    assert target_url("/media-screen/0", None, BASE + "/", HOME, False) == f"{BASE}/media-screen/0"


# --- what HA's sensor state means ----------------------------------------------------------------

def test_content_path_from_the_sensor_state():
    assert content_path("/media-screen/0") == "/media-screen/0"
    for state in ("none", "unknown", "unavailable", "", None, "media-screen/0"):
        assert content_path(state) is None


# --- kiosk.env -------------------------------------------------------------------------------------

def test_read_kiosk_url(tmp_path):
    env = tmp_path / "kiosk.env"
    env.write_text("# comment\nKIOSK_URL=http://ha:8123/x/0?kiosk\n# KIOSK_URL=http://other\n")
    assert read_kiosk_url(env) == "http://ha:8123/x/0?kiosk"


def test_read_kiosk_url_quoted_and_missing(tmp_path):
    env = tmp_path / "kiosk.env"
    env.write_text('KIOSK_URL="http://ha:8123/y"\n')
    assert read_kiosk_url(env) == "http://ha:8123/y"
    assert read_kiosk_url(tmp_path / "absent.env") is None
    env.write_text("KIOSK_APP=mpv x\n")
    assert read_kiosk_url(env) is None


# --- the DevTools endpoint -------------------------------------------------------------------------

class FakeDevTools:
    """/json/list over HTTP and one page's websocket, as Chromium serves them."""

    def __init__(self, url="about:blank"):
        self.url, self.navigations, self.ws_server = url, [], None

    async def start(self):
        self.ws_server = await websockets.serve(self._page, "127.0.0.1", 0)
        ws_port = self.ws_server.sockets[0].getsockname()[1]
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path != "/json/list":
                    self.send_error(404)
                    return
                body = json.dumps([
                    {"type": "service_worker", "url": "http://x/sw.js", "webSocketDebuggerUrl": "ws://nowhere"},
                    {"type": "page", "url": fake.url, "webSocketDebuggerUrl": f"ws://127.0.0.1:{ws_port}/devtools/page/1"},
                ]).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self.http.server_address[1]
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    async def _page(self, ws):
        async for raw in ws:
            msg = json.loads(raw)
            if msg["method"] == "Page.navigate":
                self.navigations.append(msg["params"]["url"])
                self.url = msg["params"]["url"]
                await ws.send(json.dumps({"id": msg["id"], "result": {"frameId": "1"}}))

    async def stop(self):
        self.http.shutdown()
        self.ws_server.close()
        await self.ws_server.wait_closed()


def test_reads_the_page_and_navigates():
    async def run():
        fake = FakeDevTools(url=HOME)
        await fake.start()
        try:
            browser = Browser(fake.port)
            assert await browser.page_url() == HOME
            assert await browser.navigate(f"{BASE}/media-screen/0") is True
            assert fake.navigations == [f"{BASE}/media-screen/0"]
            assert await browser.page_url() == f"{BASE}/media-screen/0"
        finally:
            await fake.stop()
    asyncio.run(run())


def test_no_endpoint_is_none_and_false():
    async def run():
        browser = Browser(1)  # nothing listens on port 1
        assert await browser.page_url() is None
        assert await browser.navigate(f"{BASE}/media-screen/0") is False
    asyncio.run(run())
