"""What the agent tells Home Assistant: heartbeats and taps on the dark screen."""

from . import VERSION


def heartbeat_payload(screen: str, output: str | None, content: str | None = None) -> dict:
    """content: the content path the browser shows (SPEC-064 Amendment 1), None for its own page."""
    return {"screen": screen, "output": output, "content": content, "agent": VERSION}


class TapLimiter:
    """At most one tap report per `min_interval` seconds."""

    def __init__(self, min_interval: float = 2.0):
        self.min_interval = min_interval
        self.last: float | None = None

    def allow(self, now: float) -> bool:
        if self.last is not None and now - self.last < self.min_interval:
            return False
        self.last = now
        return True
