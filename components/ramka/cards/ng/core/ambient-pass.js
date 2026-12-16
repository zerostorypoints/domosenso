// One deadline per mounted screen. A pause stores visible time, never elapsed wall time.
export const STEP_MS = 20000;
export function plantDwells(count, pageMs) {
  const ms = Number.isFinite(pageMs) && pageMs > 0 ? pageMs : 10000;
  const times = Array(Math.max(1, Math.ceil(count / 6))).fill(ms);
  times[times.length - 1] += Math.max(0, STEP_MS - times.length * ms);
  return times;
}

export function createPass({ now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout, refresh }) {
  let list = [], revision, passId = 0, key = "overview", view = 0;
  let timer = null, deadline, left = STEP_MS, generation = 0, disposed = false;
  const holds = new Set();
  const current = () => list.find(s => s.key === key);
  const remaining = () => timer == null ? left : Math.max(0, deadline - now());
  function stop() {
    left = remaining();
    generation++;
    if (timer != null) cancel(timer);
    timer = null;
  }
  function arm() {
    if (disposed || holds.size || timer != null || !list.length) return;
    const token = ++generation;
    deadline = now() + left;
    timer = schedule(() => {
      if (token !== generation) return;
      const more = view + 1 < (current()?.dwellsMs.length ?? 1);
      move(more ? "view" : "screen", 1);
      refresh();
    }, left);
  }
  function restart() {
    stop();
    left = current()?.dwellsMs[view] ?? STEP_MS;
    arm();
  }
  function move(axis, delta) {
    if (!list.length || disposed) return;
    if (axis === "screen") {
      const i = list.findIndex(s => s.key === key);
      if (delta > 0 && i === list.length - 1) passId++;
      key = list[i < 0 ? (delta > 0 ? 0 : list.length - 1) : (i + delta + list.length) % list.length].key;
      view = 0;
    } else {
      const n = current()?.dwellsMs.length ?? 1;
      view = (view + delta + n) % n;
    }
    restart();
  }
  return {
    sync(stops, nextRevision, arrange) {
      const prior = current();
      const changed = revision !== nextRevision;
      if (changed) {
        revision = nextRevision;
        passId++;
        key = "overview";
        view = 0;
      }
      const old = list;
      list = arrange ? arrange(stops, passId, key) : stops;
      if (changed) restart();
      else if (prior && !current()) {
        const next = old.slice(old.indexOf(prior)+1).find(s => list.some(t => t.key === s.key));
        key = next?.key ?? "overview";
        view = 0;
        restart();
      } else if (view >= (current()?.dwellsMs.length ?? 1)) {
        if (prior?.page === "photos") move("screen", 1);
        else { view = 0; restart(); }
      } else if (prior?.entries && prior.entries[view] !== current()?.entries?.[view]) restart();
      else arm();
    },
    hold(reason, active) {
      if (!!active === holds.has(reason)) return;
      if (active) { holds.add(reason); stop(); }
      else { holds.delete(reason); arm(); }
    },
    move,
    snapshot: () => ({ passId, key, view, remainingMs: remaining() }),
    destroy() { disposed = true; stop(); },
  };
}
