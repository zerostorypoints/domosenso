// The aspect "media" of a speaker's window: what it plays, with the buttons and the volume of the player panel
// (player-panel.js), and two rows: its sound, where the inputs name the entities that set it, and the page Music, where
// that page plays this speaker. A screen with `appliance_control: false` shows cover, title and volume and sets nothing.
import { callService, CHEVRON, esc } from "./base.js";
import { morph } from "./morph.js";
import { icon } from "../shell/icons.js";
import { mayControl } from "./appliance-command.js";
import { KINDS } from "./appliance-kinds.js";
import { mount as mountPlayer } from "./player-panel.js";

const SOUND = ["bass", "treble", "loudness"];
// A value just sent stands for the entity's own until that follows, so that quick taps add up; `way`: the values it may show
// meanwhile. Any other was set by somebody else.
const TRUST_MS = 3000;

const CSS = `
.dvp { display: flex; flex-direction: column; min-width: 0; }
.dvr { margin-top: 14px; }
.dvr > button, .dvr .set { width: 100%; min-height: 52px; border: 0; border-top: 1px solid var(--line); background: none; color: var(--text); font: inherit; font-size: var(--t-lead); display: flex; align-items: center; gap: 10px; padding: 4px 0; text-align: left; }
.dvr > button { cursor: pointer; }
.dvr > button span { flex: 1; }
.dvr > button svg { width: 20px; height: 20px; color: var(--faint); }
.dvr > button[aria-expanded] svg { transform: rotate(90deg); }
.dvr > button[aria-expanded="true"] svg { transform: rotate(-90deg); }
.dvr .set .k { flex: 1; min-width: 0; color: var(--muted); }
.dvr .set .v { min-width: 3.5em; text-align: center; font-variant-numeric: tabular-nums; }
.dvr .set button { min-width: var(--h-ctl); min-height: var(--h-ctl); padding: 0 14px; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); font: inherit; font-size: var(--t-body); display: grid; place-items: center; cursor: pointer; }
.dvr .set button[aria-pressed="true"] { background: var(--seg-selected-bg); color: var(--seg-selected-fg); }
.dvr .set button[disabled] { opacity: .45; cursor: default; }
.dvr button:focus-visible { outline: 2px solid var(--tungsten); outline-offset: -2px; border-radius: var(--r-ctl); }
`;

const soundOf = (ctx, m) => SOUND.filter((role) => m.controls[role] && ctx.hass.states[m.controls[role]]);

export const media = {
  id: "media",
  // A TV has its own (device-tv.js): this one tells the title.
  there: (ctx, d) => !!d.machine?.player && !!KINDS[d.machine.kind].simple && d.machine.kind !== "tv",
  entities: (ctx, d) => [d.machine.player, ...soundOf(ctx, d.machine).map((role) => d.machine.controls[role])],
  mount(host, ctx, getDevice, { onOpen = () => {} } = {}) {
    host.innerHTML = `<style>${CSS}</style><div class="dvp"></div><div class="dvr"></div>`;
    const m = () => getDevice().machine, own = () => m().player === ctx.config.media?.player, rows = host.querySelector(".dvr"), sent = new Map();
    const { service_sensor, no_skip, source_sensor } = own() ? ctx.config.media : {};
    const player = mountPlayer(host.querySelector(".dvp"), ctx, { player: m().player, service_sensor, no_skip, source_sensor, plain: true, locked: !mayControl(ctx) });
    let open = false;

    function numberOf(role) {
      const id = m().controls[role], s = ctx.state(id), last = sent.get(id), told = Number(s.value);
      if (!s.available || !Number.isFinite(told)) return null;
      if (last && (told === last.value || !last.way.has(told) || Date.now() - last.at > TRUST_MS)) sent.delete(id);
      return { id, value: sent.get(id)?.value ?? told, min: Number(s.attrs.min ?? 0), max: Number(s.attrs.max ?? 100), step: Number(s.attrs.step) > 0 ? Number(s.attrs.step) : 1 };
    }
    function rowOf(role) {
      const word = (key) => esc(ctx.t(`ng.device.sound.${key}`));
      if (role === "loudness") {
        const s = ctx.state(m().controls.loudness), on = s.value === "on";
        return `<div class="set"><span class="k">${word(role)}</span><button type="button" data-sound="loudness" aria-pressed="${on}"${s.available ? "" : " disabled"}>${word(on ? "on" : "off")}</button></div>`;
      }
      const n = numberOf(role), b = (dir, name, ic, stop) => `<button type="button" data-sound="${role}" data-step="${dir}" aria-label="${word(role)}: ${word(name)}"${stop ? " disabled" : ""}>${icon(ic)}</button>`;
      return `<div class="set"><span class="k">${word(role)}</span>${b(-1, "less", "minus", !n || n.value <= n.min)}<span class="v">${n ? esc(n.value.toLocaleString(ctx.lang)) : "—"}</span>${b(1, "more", "plus", !n || n.value >= n.max)}</div>`;
    }
    function draw() {
      player.update(ctx);
      const sound = mayControl(ctx) ? soundOf(ctx, m()) : [];
      if (!sound.length) open = false;
      morph(rows, (sound.length ? `<button type="button" data-row="sound" aria-expanded="${open}"><span>${esc(ctx.t("ng.device.sound.title"))}</span>${CHEVRON}</button>${open ? sound.map(rowOf).join("") : ""}` : "")
        + (own() ? `<button type="button" data-row="music"><span>${esc(ctx.t("ng.device.music"))}</span>${CHEVRON}</button>` : ""));
      onOpen();
    }
    rows.addEventListener("click", (e) => {
      const b = e.target.closest?.("button");
      if (!b || b.disabled) return;
      if (b.dataset.row === "music") { ctx.go({ page: "music" }); return; }
      if (b.dataset.row === "sound") {
        open = !open;
        draw();
        if (open) rows.scrollIntoView?.({ block: "end" });
        return;
      }
      if (!mayControl(ctx)) return;
      if (b.dataset.sound === "loudness") { const id = m().controls.loudness; callService(ctx, `switch.turn_${ctx.state(id).value === "on" ? "off" : "on"}`, { entity_id: id }); return; }
      const n = numberOf(b.dataset.sound);
      if (!n) return;
      const value = +Math.min(n.max, Math.max(n.min, n.value + Number(b.dataset.step) * n.step)).toFixed(6);
      if (value === n.value) return;
      sent.set(n.id, { value, at: Date.now(), way: new Set([...(sent.get(n.id)?.way ?? []), n.value, value]) });
      callService(ctx, "number.set_value", { entity_id: n.id, value });
      draw();
    });
    draw();
    return { update(c) { ctx = c; draw(); }, destroy() { player.destroy(); host.replaceChildren(); }, get open() { return open; }, get entities() { return [...player.entities, ...soundOf(ctx, m()).map((role) => m().controls[role])]; } };
  },
};
