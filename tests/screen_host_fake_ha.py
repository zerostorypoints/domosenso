"""A small Home Assistant websocket server for screen-host's agent tests (SPEC-064): auth and subscribe_entities for one entity; refuses subscribe_trigger as HA does for a non-admin user."""

import asyncio
import json

import websockets


class FakeHA:
    def __init__(self, entity="input_boolean.screen_host", state="off", token="good",
                 has_entity=True, drop_first=False, others=None):
        self.entity, self.state, self.token = entity, state, token
        self.others = dict(others or {})  # further entities: id -> state
        self.subscribed_ids = []
        self.has_entity, self.drop_first = has_entity, drop_first
        self.connections = 0
        self.auth_attempts = 0
        self.subscribers = []  # (websocket, subscription id)
        self.server = None

    @property
    def url(self):
        return f"http://127.0.0.1:{self.server.sockets[0].getsockname()[1]}"

    async def start(self):
        self.server = await websockets.serve(self.handle, "127.0.0.1", 0)

    async def stop(self):
        self.server.close()
        await self.server.wait_closed()

    async def set_state(self, state, entity=None):
        entity = entity or self.entity
        if entity == self.entity:
            self.state = state
        else:
            self.others[entity] = state
        for ws, sub_id in list(self.subscribers):
            # subscribe_entities' compressed change: {"c": {entity: {"+": {"s": state}}}}
            event = {"c": {entity: {"+": {"s": state, "lc": 1.0}}}}
            try:
                await ws.send(json.dumps({"id": sub_id, "type": "event", "event": event}))
            except websockets.ConnectionClosed:
                pass

    async def handle(self, ws):
        self.connections += 1
        await ws.send(json.dumps({"type": "auth_required"}))
        auth = json.loads(await ws.recv())
        self.auth_attempts += 1
        if auth.get("access_token") != self.token:
            await ws.send(json.dumps({"type": "auth_invalid", "message": "Invalid access token"}))
            return
        await ws.send(json.dumps({"type": "auth_ok"}))
        if self.drop_first and self.connections == 1:
            await ws.close()
            return
        async for raw in ws:
            msg = json.loads(raw)
            if msg["type"] == "get_states":
                states = [{"entity_id": self.entity, "state": self.state}] if self.has_entity else []
                await ws.send(json.dumps({"id": msg["id"], "type": "result", "success": True, "result": states}))
            elif msg["type"] == "subscribe_trigger":
                # HA allows subscribe_trigger to admins only; the screen's user is not one.
                await ws.send(json.dumps({"id": msg["id"], "type": "result", "success": False,
                                          "error": {"code": "unauthorized", "message": "Unauthorized"}}))
            elif msg["type"] == "subscribe_entities":
                assert msg.get("entity_ids")[0] == self.entity
                self.subscribed_ids = msg["entity_ids"]
                self.subscribers.append((ws, msg["id"]))
                await ws.send(json.dumps({"id": msg["id"], "type": "result", "success": True, "result": None}))
                added = {self.entity: {"s": self.state, "a": {}, "lc": 1.0}} if self.has_entity else {}
                for other in msg["entity_ids"][1:]:
                    if other in self.others:
                        added[other] = {"s": self.others[other], "a": {}, "lc": 1.0}
                await ws.send(json.dumps({"id": msg["id"], "type": "event", "event": {"a": added}}))


async def wait_for(predicate, timeout=5.0):
    async def poll():
        while not predicate():
            await asyncio.sleep(0.02)
    await asyncio.wait_for(poll(), timeout)
