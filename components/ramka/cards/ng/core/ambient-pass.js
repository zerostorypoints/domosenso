// One deadline per mounted screen. A hold stores visible time, never elapsed wall time. `pause` is the person's: the
// screen stays, its own views (a break's photos) go on turning, from the last one to the first again.
export const STEP_MS = 20000;
export function plantDwells(count, pageMs) {
  const ms = Number.isFinite(pageMs) && pageMs > 0 ? pageMs : 10000;
  const times = Array(Math.max(1, Math.ceil(count / 6))).fill(ms);
  times[times.length - 1] += Math.max(0, STEP_MS - times.length * ms);
  return times;
}

export function createPass({ now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout, refresh }) {
  let list = [], revision, passId = 0, key = "overview", view = 0;
  let timer = null, loading, deadline, left = STEP_MS, generation = 0, disposed = false, paused = false;
  const holds = new Set();
  const current = () => list.find(s => s.key === key);
  const remaining = () => loading || timer == null ? left : Math.max(0, deadline - now());
  function stop() {
    if (loading && timer != null) loading.ms = Math.max(0, deadline - now());
    else left = remaining();
    generation++;
    if (timer != null) cancel(timer);
    timer = null;
  }
  function arm() {
    if (disposed || holds.size || timer != null || !list.length) return;
    const token = ++generation;
    const delay = loading?.ms ?? left;
    deadline = now() + delay;
    timer = schedule(() => {
      if (token !== generation) return;
      if (loading) {
        const { fail } = loading;
        loading = null;
        restart();
        fail();
        return;
      }
      const more = paused || view + 1 < (current()?.dwellsMs.length ?? 1);
      move(more ? "view" : "screen", 1);
      refresh();
    }, delay);
  }
  function restart() {
    stop();
    loading = null;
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
      const next = (view + delta + n) % n;
      // A swipe within a one-photo break keeps the same mounted image.
      if (loading && next === view) return;
      view = next;
    }
    restart();
  }
  // From a screen that does not stay to the nearest one before it that does, else to what Ambient starts with.
  function back(stays) {
    if (disposed || stays(key)) return;
    const before = list.slice(0, Math.max(0, list.findIndex(s => s.key === key))).filter(s => stays(s.key));
    key = before.length ? before[before.length - 1].key : "overview";
    view = 0;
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
        if (prior?.page === "photos" && !paused) move("screen", 1);
        else { view = 0; restart(); }
      } else if (prior?.entries && prior.entries[view] !== current()?.entries?.[view]) restart();
      else arm();
    },
    // The loading deadline uses the same holds as the visible dwell. A failed
    // image can be replaced only when the screen becomes visible again.
    waitForPhoto(fail) {
      stop();
      const request = loading = { ms:12000, fail };
      arm();
      return (failed = false) => {
        if (loading !== request) return;
        stop();
        if (failed) request.ms = 0;
        else loading = null;
        arm();
      };
    },
    hold(reason, active) {
      if (!!active === holds.has(reason)) return;
      if (active) { holds.add(reason); stop(); }
      else { holds.delete(reason); arm(); }
    },
    pause(on) { paused = !!on; },
    move,
    back,
    snapshot: () => ({ passId, key, view, remainingMs: remaining() }),
    destroy() { disposed = true; stop(); },
  };
}
