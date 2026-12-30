// The aspect "control" of a TV's window (SPEC-110): on and off, volume, sound, playback and what is chosen on it, each only where its
// media_player has it. No title is shown anywhere: what somebody watches is theirs.
//
// On and off act only when held for a second and go through appliance-command.js, which waits for the TV's answer: one that
// does not wake over the network is told as not confirmed. The rest is a tap, sent at once, unless Home Assistant or the TV is out of reach.
import { icon } from "../shell/icons.js";
import { tvOf } from "./appliance-data.js";
import { commandOf, mayControl, reachable, readCommand, send, waiting, watchCommands } from "./appliance-command.js";
import { CHEVRON, callService, esc } from "./base.js";
import { CONTROL_CSS } from "./device-control.js";
import { holdButton } from "./hold-button.js";
import { morph } from "./morph.js";

const PAUSE = 1, VOLUME_SET = 4, MUTE = 8, TURN_ON = 128, TURN_OFF = 256, VOLUME_STEP = 1024, SOURCE = 2048, PLAY = 16384;
const STEP = .05;
// What has just appeared under a finger is not meant by the second tap of a double one.
const QUIET_MS = 400, SAY_MS = 8000;
// How long a volume set here counts before the player has told it: the next tap goes on from it.
const DRAFT_MS = 5000;

const CSS = `${CONTROL_CSS}
.aps .set { display: flex; align-items: center; gap: 10px; min-height: 60px; font-size: var(--t-lead); }
.aps .set .k { flex: 1; }
.aps .set .n { min-width: 3.2em; text-align: center; font-size: var(--t-title); font-variant-numeric: tabular-nums; }
.aps .set button { min-width: var(--h-ctl); height: var(--h-ctl); padding: 0; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--text); font: inherit; display: grid; place-items: center; cursor: pointer; }
.aps .set button[data-do="mute"] { padding: 0 16px; }
.aps .set button[disabled] { opacity: .45; cursor: default; }
.aps .set svg.i { width: 22px; height: 22px; }
`;

const entityOf = (hass, m) => hass.states[m.player];
const has = (s, bit) => ((Number(s?.attributes?.supported_features) || 0) & bit) === bit;
const asleep = (s) => ["off", "standby"].includes(s?.state), gone = (s) => !s || ["unavailable", "unknown"].includes(s.state);

export const tv = {
  id: "control",
  there: (ctx, d) => d.machine?.kind === "tv" && !!entityOf(ctx.hass, d.machine) && (mayControl(ctx) || d.machine.state === "showing"),
  // For the charts: whether it was on. The player's own history would tell more.
  entities: (ctx, d) => [d.machine.entity],
  mount,
};

function mount(host, ctx, getDevice, { onOpen = () => {} } = {}) {
  const t = (key) => ctx.t(`ng.device.tv.${key}`), sheet = (key, vars) => ctx.t(`ng.appliances.sheet.${key}`, vars);
  host.innerHTML = `<style>${CSS}</style><div class="aps"><div class="aps-now"><div class="aps-help"></div><div class="aps-acts"></div>`
    + '<p class="aps-note" role="status"></p></div><div class="aps-side"><div class="aps-rows"></div></div></div>';
  const $ = (s) => host.querySelector(s), box = $(".aps"), acts = $(".aps-acts"), rows = $(".aps-rows"), note = $(".aps-note"), root = host.getRootNode(), card = host.closest(".card");
  let m = getDevice().machine, hold = null, shown = null, open = null, said = null, hush = 0, quiet = 0, draft = null, forget = 0;

  const words = (el, s) => { el.hidden = !s; if (el.textContent !== s) el.textContent = s; };
  const player = () => entityOf(ctx.hass, m), sources = () => player()?.attributes?.source_list ?? [];
  const maySend = () => mayControl(ctx) && m.state !== "offline";
  const mayTap = () => maySend() && m.state === "showing";

  function say(key) {
    clearTimeout(hush);
    said = key ? sheet(key) : null;
    if (said) hush = setTimeout(() => { said = null; draw(); }, SAY_MS);
  }

  // ---- On and off

  function turn(on, from) {
    const id = m.player, why = send(ctx, {
      entity: m.entity, mode: from, call: ["media_player", on ? "turn_on" : "turn_off", { entity_id: id }],
      supported: (h, unit) => has(unit, on ? TURN_ON : TURN_OFF),
      // Some TVs are out of reach as soon as they are off: that is what was asked for.
      done: (h) => { const s = h.states[id]; return !!s && (gone(s) ? !on : asleep(s) !== on); },
    });
    say(why && why !== "busy" ? `refused.${why}` : null);
    draw();
  }
  function drawActs() {
    const s = player(), off = m.state === "off", act = maySend() && has(s, off ? TURN_ON : TURN_OFF) ? (off ? "on" : "off") : null, key = `${m.player} ${act}`;
    if (key !== shown) {
      // What the finger was held for is no longer what it would do.
      if (hold?.active) say("refused.changed");
      hold?.destroy(); hold = null;
      acts.innerHTML = act ? `<button type="button" class="aps-act" data-act="${act}" aria-description="${esc(sheet("hold"))}"><span class="disc">${icon("power")}</span><span>${esc(t(`turn_${act}`))}</span></button>` : "";
      if (act) hold = holdButton(acts.firstChild, { onHold: () => turn(act === "on", player()?.state), onShort: () => { say("hold"); draw(); } });
      acts.hidden = !act;
      shown = key;
    }
    words($(".aps-help"), m.state === "offline" ? sheet("help.offline") : "");
  }

  // ---- The rows

  const row = (inner) => `<div class="aps-row">${inner}</div>`, told = (label, value) => row(`<div class="rw"><span class="k">${esc(label)}</span><span class="v">${esc(value)}</span></div>`);
  const button = (what, name, body, more = "") => `<button type="button" data-do="${what}" aria-label="${esc(name)}"${more}>${body}</button>`;
  function drawRows() {
    const s = player(), out = [], may = mayTap();
    // A list that is no longer what was opened closes: a tap must not meet another source than it aimed at.
    if (open && (!may || open !== JSON.stringify(sources()))) { open = null; quiet = performance.now() + QUIET_MS; }
    if (m.state === "showing") {
      const { source, muted } = tvOf(ctx, m), volume = volumeNow(), level = volume === null ? "—" : String(Math.round(volume * 100));
      const steps = has(s, VOLUME_STEP) || (has(s, VOLUME_SET) && volume !== null);
      if (may && steps) out.push(row(`<div class="set"><span class="k">${esc(t("volume"))}</span>${button("down", t("quieter"), icon("minus"), volume === 0 ? " disabled" : "")}<span class="n" aria-live="polite">${esc(level)}</span>${button("up", t("louder"), icon("plus"), volume !== null && volume >= 1 ? " disabled" : "")}</div>`));
      else if (volume !== null) out.push(told(t("volume"), level));
      if (may && has(s, MUTE)) out.push(row(`<div class="set"><span class="k">${esc(t("sound"))}</span>${button("mute", `${t("sound")}: ${t(muted ? "muted" : "heard")}`, esc(t(muted ? "muted" : "heard")), ` aria-pressed="${!muted}"`)}</div>`));
      else if (muted) out.push(told(t("sound"), t("muted")));
      if (may && has(s, PLAY | PAUSE)) out.push(row(`<div class="set"><span class="k">${esc(t("play"))}</span>${button("play", t("play_pause"), `${icon("play")}`)}</div>`));
      const now = source || t("none");
      if (may && has(s, SOURCE) && sources().length) out.push(row(`<button type="button" class="rw" data-role="source" aria-expanded="${!!open}"><span class="k">${esc(t("source"))}</span><span class="v">${esc(now)}</span>${CHEVRON}</button>`
        + (open ? `<div class="aps-list" role="group" aria-label="${esc(t("source"))}">${sources().map((o, i) => `<button type="button" data-option="${i}" aria-pressed="${String(o) === source}">${esc(o)}</button>`).join("")}</div>` : "")));
      else if (source) out.push(told(t("source"), source));
    }
    morph(rows, out.join(""));
    rows.hidden = !out.length;
    box.toggleAttribute("data-single", !out.length);
  }

  function draw() {
    const inside = root.activeElement && root.activeElement !== card && host.contains(root.activeElement), next = getDevice().machine;
    if (m.player !== next.player) { if (hold?.active || open) say("refused.changed"); shown = open = null; draft = null; }
    m = next;
    box.dataset.state = m.state;
    box.toggleAttribute("data-narrow", ctx.size?.w < 760 || (host.clientWidth > 0 && host.clientWidth < 500));
    drawActs(); drawRows();
    const last = commandOf(ctx, m.entity), busy = last?.status === "sent", wrong = !!last && !busy;
    for (const b of box.querySelectorAll("button")) if (busy) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
    note.dataset.kind = !said && wrong ? "wrong" : "";
    words(note, busy ? sheet("sent") : said ?? (wrong ? sheet(last.status, { error: last.error }) : ""));
    note.hidden = false;
    if (inside && !host.contains(root.activeElement)) card?.focus({ preventScroll: true });
    onOpen();
  }

  function volumeNow() {
    const { volume } = tvOf(ctx, m);
    if (draft !== null && volume !== null && Math.abs(volume - draft) < .005) draft = null;
    return draft ?? volume;
  }
  // One tap, one call, on what is there now. Returns whether it went out.
  function tap(service, data = {}) {
    const hass = reachable(ctx), s = hass?.states[m.player];
    if (!hass || gone(s) || asleep(s)) { say(hass ? "refused.changed" : "refused.disconnected"); draw(); return false; }
    callService({ hass }, `media_player.${service}`, { entity_id: m.player, ...data });
    return true;
  }
  function step(dir) {
    const volume = volumeNow();
    if (has(player(), VOLUME_STEP)) { tap(dir > 0 ? "volume_up" : "volume_down"); return; }
    if (volume === null) return;
    const next = +Math.min(1, Math.max(0, volume + dir * STEP)).toFixed(2);
    if (!tap("volume_set", { volume_level: next })) return;
    draft = next;
    clearTimeout(forget); forget = setTimeout(() => { draft = null; draw(); }, DRAFT_MS);
    draw();
  }
  rows.addEventListener("click", (e) => {
    const b = e.target.closest?.("button");
    if (!b || b.disabled || !mayTap() || waiting(ctx, m.entity) || performance.now() < quiet) return;
    if (b.dataset.do === "up" || b.dataset.do === "down") step(b.dataset.do === "up" ? 1 : -1);
    else if (b.dataset.do === "mute") tap("volume_mute", { is_volume_muted: !tvOf(ctx, m).muted });
    else if (b.dataset.do === "play") tap("media_play_pause");
    else if (b.dataset.role === "source") {
      open = open ? null : JSON.stringify(sources());
      quiet = performance.now() + QUIET_MS;
      draw();
      if (open) rows.querySelector('[data-role="source"]')?.parentElement.scrollIntoView?.({ block: "nearest" });
    } else if (b.dataset.option !== undefined && open) {
      const source = sources()[Number(b.dataset.option)];
      open = null; quiet = performance.now() + QUIET_MS;
      if (source !== undefined && String(source) !== tvOf(ctx, m).source) tap("select_source", { source });
      draw();
      rows.querySelector('[data-role="source"]')?.focus({ preventScroll: true });
    }
  });

  const unwatch = watchCommands(() => draw());
  quiet = performance.now() + QUIET_MS;
  draw();
  return {
    update(c) { ctx = c; draw(); },
    destroy() { hold?.destroy(); clearTimeout(hush); clearTimeout(forget); unwatch(); readCommand(m.entity); host.replaceChildren(); },
    hide() { if (hold?.active) hold.cancel(); },
    get open() { return !!open; },
    // A list needs some height to be read in.
    get floor() { return mayControl(ctx) ? 300 : 0; },
    get entities() { return [m.entity, m.player]; },
  };
}
