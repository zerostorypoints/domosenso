// The card is made here and at once, not as the pages host theirs: the window takes its height from it when it opens.
//
// The aspect "energy" of a device's window: all that concerns electricity, drawn by the card of the component energy
// (energy-device-card). Ramka adds what only it knows: what this run has used and cost and how much of it the sun gave, or the last one that ended.
import { runs } from "./appliance-data.js";
import { readRun, runOf } from "./appliance-run.js";
import { costOf } from "./cost.js";

const CARD = "energy-device-card";

// The machine as it stood when its last run ended; that stays until the next one begins.
const ended = (m) => (m.lastRun ? { ...m, state: "done", since: m.lastRun.since, finished: m.lastRun.finished } : null);

// Windows open before the card is loaded. One wait for all: in a home without it that promise never settles, and what waits stays in memory.
const early = new Set();
let waits = false;
function cardReady(done) {
  if (globalThis.customElements?.get(CARD)) return () => {};
  early.add(done);
  if (!waits) { waits = true; globalThis.customElements?.whenDefined(CARD).then(() => { const all = [...early]; early.clear(); all.forEach((f) => f()); }); }
  return () => early.delete(done);
}

export const energy = {
  id: "energy",
  there: (ctx, d) => !!(d.stat || d.rate) && !!globalThis.customElements?.get(CARD),
  // The card may be loaded after the window was opened.
  ready: cardReady,
  entities: (ctx, d) => [d.rate, d.stat, d.voltage, d.current].filter(Boolean),
  mount(host, ctx, getDevice) {
    const { stat, rate, voltage, current } = getDevice(), config = Object.fromEntries(Object.entries({ stat, rate, voltage, current }).filter(([, v]) => v)), { most, typical } = getDevice().machine ?? {};
    let run = null, asked = null, dead = false;
    let card = document.createElement(CARD);
    // A card that throws leaves a line of text; the window and its other tabs go on.
    const set = (work) => {
      if (!card) return;
      try { work(card); } catch { card.remove(); card = null; host.textContent = ctx.t("ng.energy.missing"); }
    };
    const give = () => set((c) => { c.run = run; c.hass = ctx.hass; });
    set((c) => c.setConfig({ type: `custom:${CARD}`, ...config, ...(most ? { max: most, ...(typical && { typical }) } : {}) }));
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
      readRun(ctx.hass, { ...which, readings: { energy: stat, cost: costOf(ctx.hass, stat), green: ctx.hass?.states?.[`${stat}_green`] ? `${stat}_green` : null } }, now).then((read) => {
        if (dead || asked !== key || !read) return;
        const { used: kwh, cost, green } = read;
        if (run?.kwh === kwh && run?.cost === cost && run?.green === green && run?.key === key) return;
        run = kwh === null ? null : { key, label: ctx.t(`ng.device.run.${over ? "last" : "this"}.${m.kind}`), kwh, cost, green };
        give();
      });
    }
    count();
    return { update(c) { ctx = c; count(); give(); }, destroy() { dead = true; host.replaceChildren(); }, entities: Object.values(config) };
  },
};
