"""python3 -m screen_agent /etc/screen-host/agent.conf"""

import asyncio
import logging
import sys
from pathlib import Path

from .agent import Agent
from .ha import follow, load_config, post_webhook
from .output import output_status, set_power
from .touch import watch_taps


async def main(conf: Path) -> None:
    cfg = load_config(conf)
    agent = Agent(cfg, set_power=set_power, outputs=output_status,
                  post=lambda payload: post_webhook(cfg.ha_url, cfg.webhook_id, payload))
    # Before HA answers: the kiosk just started, so put the screen as it last was.
    await agent.apply_saved()

    async def heartbeats():
        while True:
            await asyncio.sleep(cfg.heartbeat)
            await agent.tick()

    await asyncio.gather(follow(cfg, agent.apply), heartbeats(), watch_taps(cfg.touch_device, agent.on_tap))


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    asyncio.run(main(Path(sys.argv[1] if len(sys.argv) > 1 else "/etc/screen-host/agent.conf")))
