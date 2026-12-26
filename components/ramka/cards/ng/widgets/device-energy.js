// The card is made here and at once, not as the pages host theirs: the window takes its height from it when it opens.
//
// The aspect "energy" of a device's window: all that concerns electricity, drawn by the card of the component energy
// (energy-device-card). Ramka adds what only it knows: what this run has used, or the last one that ended.
import { runs } from "./appliance-data.js";
import { readRun, runOf } from "./appliance-run.js";

const CARD = "energy-device-card";

// The machine as it stood when its last run ended; that stays until the next one begins.
const ended = (m) => (m.lastRun ? { ...m, state: "done", since: m.lastRun.since, finished: m.lastRun.finished } : null);

export const energy = {
  id: "energy",
  there: (ctx, d) => !!(d.stat || d.rate) && !!globalThis.customElements?.get(CARD),
  // The card may be loaded after the window was opened.
  ready(done) { if (!globalThis.customElements?.get(CARD)) globalThis.customElements?.whenDefined(CARD).then(done); },
  entities: (ctx, d) => [d.rate, d.stat, d.voltage, d.current].filter(Boolean),
  mount(host, ctx, getDevice) {
    const { stat, rate, voltage, current } = getDevice(), config = Object.fromEntries(Object.entries({ stat, rate, voltage, current }).filter(([, v]) => v));
    let run = null, asked = null, dead = false;
    let card = document.createElement(CARD);
    // A card that throws leaves a line of text; the window and its other tabs go on.
    const set = (work) => {
      if (!card) return;
      try { work(card); } catch { card.remove(); card = null; host.textContent = ctx.t("ng.energy.missing"); }
    };
    const give = () => set((c) => { c.run = run; c.hass = ctx.hass; });
    set((c) => c.setConfig({ type: `custom:${CARD}`, ...config }));
    give();
    if (card) host.append(card);
    function count() {
      const m = getDevice().machine, now = new Date();
      if (!m || !stat || !runs(m)) return;
      const open = runOf(m, now), which = open ? m : ended(m), over = !open || m.state === "done";
      if (!which) { run = null; return; }
      // Another run than the one shown: its figure must not stand under the new name.
      const key = `${which.since?.getTime()} ${over}`;
      if (key !== asked && asked !== null) run = null;
      asked = key;
      readRun(ctx.hass, { ...which, readings: { energy: stat } }, now).then((read) => {
        if (dead || asked !== key || !read) return;
        const kwh = read.used;
        if (run?.kwh === kwh && run?.key === key) return;
        run = kwh === null ? null : { key, label: ctx.t(`ng.device.run.${over ? "last" : "this"}.${m.kind}`), kwh };
        give();
      });
    }
    count();
    return { update(c) { ctx = c; count(); give(); }, destroy() { dead = true; host.replaceChildren(); }, entities: Object.values(config) };
  },
};
