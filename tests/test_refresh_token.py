"""SPEC-071: `--refresh-token-file`: a refresh token exchanged at /auth/token, the access token kept in memory."""
import argparse
import json
import threading
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs

import pytest

from domosenso_cli import recommend
from domosenso_cli.errors import DomosensoError
from domosenso_cli.ha_api import HA, exchange_refresh_token

REFRESH = "refresh-secret-value"


@contextmanager
def token_stub(status=200, reply=None):
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers["Content-Length"])).decode()
            seen.append({"path": self.path, "type": self.headers["Content-Type"], "form": parse_qs(body)})
            out = json.dumps(reply if reply is not None else {"access_token": "abc", "expires_in": 1800}).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(out)))
            self.end_headers()
            self.wfile.write(out)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", seen
    finally:
        server.shutdown()
        server.server_close()
        thread.join(10)


def credentials(tmp_path: Path, **fields) -> Path:
    path = tmp_path / "ha-refresh.json"
    path.write_text(json.dumps(fields))
    return path


def test_exchange_returns_the_access_token(tmp_path):
    path = credentials(tmp_path, client_id="http://client/", refresh_token=REFRESH)
    with token_stub() as (url, seen):
        assert exchange_refresh_token(url, path) == "abc"
    assert seen[0]["path"] == "/auth/token"
    assert seen[0]["type"] == "application/x-www-form-urlencoded"
    assert seen[0]["form"] == {"grant_type": ["refresh_token"], "client_id": ["http://client/"], "refresh_token": [REFRESH]}


def test_missing_client_id_names_the_file_not_the_token(tmp_path):
    path = credentials(tmp_path, refresh_token=REFRESH)
    with pytest.raises(DomosensoError, match="ha-refresh.json") as err:
        exchange_refresh_token("http://127.0.0.1:9", path)
    assert REFRESH not in str(err.value)


def test_refused_exchange_does_not_echo_the_token(tmp_path):
    path = credentials(tmp_path, client_id="c", refresh_token=REFRESH)
    with token_stub(status=400, reply={"error": "invalid_grant"}) as (url, _):
        with pytest.raises(DomosensoError, match="HTTP 400") as err:
            exchange_refresh_token(url, path)
    assert REFRESH not in str(err.value)


def _args(tmp_path, **kw) -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    recommend.add_ha_arguments(parser)
    argv = []
    for key, value in kw.items():
        argv += [f"--{key.replace('_', '-')}", str(value)]
    args = parser.parse_args(argv)
    args.home = tmp_path
    return args


def test_open_ha_with_a_refresh_token_file(tmp_path):
    path = credentials(tmp_path, client_id="c", refresh_token=REFRESH)
    with token_stub() as (url, _):
        ha = recommend.open_ha(_args(tmp_path, from_ha=url, refresh_token_file=path))
    assert isinstance(ha, HA) and ha.url == url


def test_both_token_options_are_refused(tmp_path):
    with pytest.raises(DomosensoError, match="either"):
        recommend.open_ha(_args(tmp_path, from_ha="http://x", token_file="t", refresh_token_file="r"))


def test_refresh_token_file_needs_a_url(tmp_path):
    with pytest.raises(DomosensoError, match="URL"):
        recommend.open_ha(_args(tmp_path, from_ha="production", refresh_token_file="r"))
