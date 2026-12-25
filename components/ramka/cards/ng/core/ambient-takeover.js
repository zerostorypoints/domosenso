// Which takeover is on Ambient's screen: the music, a space of the appliances (pages/ambient.js). A claim
// asks for the screen: { id, key, until? }. One alone keeps it; several take turns every stepMs, the newest
// first. `dismiss` (a swipe) sends away the one on screen until its key changes or it ends and comes again;
// `until` (ms) is when a claim ends by itself. One timer at most: the next turn or the next end, then `refresh`,
// which is to call `sync` again.
//
// memory: a Map (claim id -> the key it was dismissed with) that may outlive the controller, for a screen that is
// left and entered again. What a controller has seen end is forgotten there.
export function createTakeover({ now = Date.now, schedule = setTimeout, cancel = clearTimeout, refresh, stepMs = 20000, memory = new Map() }) {
  let claims = [], queue = [], shown = null, turnAt = 0, timer = null, gone = false;

  function settle() {
    if (timer !== null) cancel(timer);
    timer = null;
    const front = queue[0] ?? null;
    if (!front) { shown = null; return null; }
    const at = now();
    // Alone it has no turn to end; the first of several, or a new one, gets a whole one.
    if (front !== shown) turnAt = at + stepMs;
    // Never longer than a turn, also when the tablet's clock is set back meanwhile.
    turnAt = queue.length < 2 ? Infinity : Math.min(turnAt, at + stepMs);
    shown = front;
    const ends = claims.filter((c) => queue.includes(c.id) && Number.isFinite(c.until)).map((c) => c.until - at);
    const wait = Math.min(...ends, turnAt - at);
    if (Number.isFinite(wait)) timer = schedule(wake, Math.max(0, wait));
    return front;
  }

  function wake() {
    timer = null;
    if (queue.length > 1 && now() >= turnAt) queue.push(queue.shift());
    refresh();
  }

  return {
    // The claims as they are now, in order; the id that is to be on screen, or null.
    sync(next) {
      if (gone) return null;
      const at = now(), asking = next.filter((c) => !(c.until <= at));
      for (const c of claims) if (!asking.some((n) => n.id === c.id)) memory.delete(c.id);
      claims = asking;
      for (const c of claims) if (memory.has(c.id) && memory.get(c.id) !== c.key) memory.delete(c.id);
      const wanted = claims.map((c) => c.id).filter((id) => !memory.has(id));
      queue = [...wanted.filter((id) => !queue.includes(id)), ...queue.filter((id) => wanted.includes(id))];
      return settle();
    },
    // Sends away the one on screen; what is on screen then, or null.
    dismiss() {
      const claim = claims.find((c) => c.id === shown);
      if (!claim) return null;
      memory.set(claim.id, claim.key);
      queue = queue.filter((id) => id !== claim.id);
      return settle();
    },
    destroy() {
      gone = true;
      claims = []; queue = [];
      settle();
    },
  };
}
