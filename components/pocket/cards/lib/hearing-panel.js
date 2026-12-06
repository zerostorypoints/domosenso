// Media's Sound view, the ears (SPEC-068): this week's listening allowance as the media screen shows it
// (WHO-ITU H.870 mode 1, 80 dB for 40 h; the media screen's sensors, sensor.<prefix>_listening), as a
// ring with the share, and under it the last seven days' shares as bars (H.870 Appendix VII's day by
// day), today's highlighted; then today's peak and the last seven evenings (low-high, the mean a dot).
//
//   renderHearing(ctx) -> {el, update(ctx, data)}
//   data = {now (dB), share, days: [{date, share}], peak, evenings: [{date, mean, min, max}], level (entity)} | null
//
// It is Media's Room view (the media screen's Room): the level now first, large, with Apple's Noise app's
// word for it (lib/media-screen/dose.js levelWord), opening the room level's trend.
//
// The words stay calm: no warning colour before 100 %; from 100 % the fair colour and one line saying
// what to do. A day's bar and the evenings open the room level's trend sheet.

import { formatDate } from "./i18n.js";
import { levelWord } from "./media-screen/dose.js";
import { el, number, setAttr, setText } from "./page-kit.js";

const R = 26;
const ROUND = 2 * Math.PI * R;

export const STYLE = `
  .media .hearing[hidden], .media .hearing [hidden] { display: none; }
  .media .hearing .now[hidden] { display: none; }
  .media .hearing .now { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px;
                         width: 100%; margin: 12px 0 0; padding: 14px; border-radius: 18px; background: var(--card);
                         border: 1px solid var(--line); color: var(--fg); font: inherit; text-align: left; cursor: pointer; }
  .media .hearing .now b { font-size: 40px; font-weight: 700; letter-spacing: -1px; font-variant-numeric: tabular-nums; }
  .media .hearing .now small { font-size: 15px; color: var(--mut); margin-left: 6px; }
  .media .hearing .now span { font-size: 15px; color: var(--mut); }
  .media .hearing .box { margin-top: 12px; padding: 14px; border-radius: 18px; background: var(--card); border: 1px solid var(--line); }
  .media .hearing .head { display: flex; align-items: center; gap: 14px; }
  .media .hearing svg.ring { flex: 0 0 auto; width: 72px; height: 72px; }
  .media .hearing .ring circle { fill: none; stroke-width: 6; }
  .media .hearing .ring .track { stroke: var(--line); }
  .media .hearing .ring .arc { stroke: var(--acc); stroke-linecap: round; transform: rotate(-90deg); transform-origin: 50% 50%; }
  .media .hearing.used .ring .arc { stroke: var(--warn); }
  .media .hearing .ring text { fill: var(--fg); font-size: 15px; font-weight: 650; text-anchor: middle; dominant-baseline: central; }
  .media .hearing .words { min-width: 0; overflow-wrap: break-word; }
  .media .hearing .words b { display: block; font-size: 15.5px; font-weight: 650; }
  .media .hearing .words small { display: block; margin-top: 4px; font-size: 12.5px; color: var(--mut); }
  .media .hearing .used-line { margin: 10px 0 0; font-size: 14px; color: var(--warn); font-weight: 600; }
  /* One target (a day's column is narrower than a finger on a small phone): it opens the room level's trend. */
  .media .hearing .days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; width: 100%; margin: 14px 0 0;
                          padding: 0; border: 0; background: none; font: inherit; cursor: pointer; }
  .media .hearing .day { min-width: 0; color: var(--mut); font-size: 11.5px; display: flex; flex-direction: column;
                         align-items: stretch; justify-content: flex-end; gap: 4px; }
  .media .hearing .day .col { height: 60px; display: flex; align-items: flex-end; }
  .media .hearing .day i { display: block; width: 100%; min-height: 3px; border-radius: 4px; background: var(--chip); }
  .media .hearing .day.today i { background: var(--acc); }
  .media .hearing .day.today { color: var(--fg); font-weight: 600; }
  .media .hearing .rows { margin-top: 12px; padding: 0 14px; border-radius: 18px; background: var(--card); border: 1px solid var(--line); }
  .media .hearing .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-height: 48px;
                         width: 100%; margin: 0; padding: 0; border: 0; background: none; color: var(--fg); font: inherit;
                         font-size: 15px; text-align: left; overflow-wrap: break-word; }
  .media .hearing .row + .row { border-top: 1px solid var(--line); }
  .media .hearing .row span:last-child { color: var(--mut); font-variant-numeric: tabular-nums; }
  .media .hearing button.row { cursor: pointer; }
  .media .hearing .eve { display: block; width: 100%; height: 64px; margin: 4px 0 10px; }
  .media .hearing .eve line { stroke: var(--line); stroke-width: 5; stroke-linecap: round; }
  .media .hearing .eve circle { fill: var(--acc); }
  .media .hearing .eve text { fill: var(--mut); font-size: 9px; text-anchor: middle; }
  .media .hearing button:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
`;

export function renderHearing(ctx) {
  const root = el("div", "hearing", `
    <button class="now" type="button"><span class="v"><b></b><small></small></span><span class="word"></span></button>
    <div class="box allowance"><div class="head">
      <svg class="ring" viewBox="0 0 72 72" aria-hidden="true"><circle class="track" cx="36" cy="36" r="${R}"></circle><circle class="arc" cx="36" cy="36" r="${R}"></circle><text x="36" y="36"></text></svg>
      <div class="words"><b></b><small></small></div></div>
      <p class="used-line"></p><button class="days" type="button"></button></div>
    <div class="rows"><div class="row peak"><span></span><span></span></div><button class="row evenings" type="button"><span></span><span></span></button><svg class="eve" viewBox="0 0 280 64" preserveAspectRatio="none" aria-hidden="true"></svg></div>`);
  const q = (s) => root.querySelector(s);
  const parts = { ctx, data: null, allowance: q(".allowance"), arc: q(".arc"), pct: q(".ring text"), title: q(".words b"),
    small: q(".words small"), used: q(".used-line"), days: q(".days"), peak: q(".peak"), evenings: q(".evenings"),
    eve: q(".eve"), rows: q(".rows"), dayKey: null };
  const openLevel = () => {
    const id = parts.data?.level;
    if (id) parts.ctx.openSheet?.({ kind: "trend", entity: id, title: parts.ctx.t("card.pocket.hearing.room_level"), digits: 0 });
  };
  parts.evenings.addEventListener("click", openLevel);
  root.querySelector(".now").addEventListener("click", openLevel);
  parts.days.addEventListener("click", openLevel);
  parts.openLevel = openLevel;
  setAttr(parts.arc, "stroke-dasharray", `0 ${ROUND}`);

  const update = (next, data) => {
    parts.ctx = next;
    parts.data = data;
    root.hidden = !data;
    if (!data) return;
    const { t } = next;
    const nowBox = root.querySelector(".now");
    nowBox.hidden = !Number.isFinite(data.now);
    if (Number.isFinite(data.now)) {
      setText(nowBox.querySelector("b"), number(next, data.now, 0));
      setText(nowBox.querySelector("small"), t("card.pocket.hearing.db_now"));
      const word = levelWord(data.now);
      setText(nowBox.querySelector(".word"), word ? t(`card.pocket.hearing.word.${word}`) : "");
      setAttr(nowBox, "aria-label", t("card.pocket.hearing.now_label", { value: number(next, data.now, 0) }));
    }
    const share = Number.isFinite(data.share) ? data.share : null;
    parts.allowance.hidden = share == null;
    const used = share != null && share >= 100;
    root.classList.toggle("used", used);
    if (share != null) {
      const shown = Math.round(share);
      setText(parts.pct, t("card.pocket.hearing.pct", { value: number(next, shown, 0) }));
      setAttr(parts.arc, "stroke-dasharray", `${(Math.min(100, share) / 100) * ROUND} ${ROUND}`);
      setText(parts.title, t("card.pocket.hearing.share", { value: number(next, shown, 0) }));
      setText(parts.small, t("card.pocket.hearing.basis"));
      parts.used.hidden = !used;
      setText(parts.used, t("card.pocket.hearing.used"));
    }
    const days = data.days ?? [];
    parts.days.hidden = days.length === 0;
    const top = Math.max(...days.map((d) => d.share), 0.01);
    const key = days.map((d) => `${d.date.getTime()}:${d.share.toFixed(2)}`).join(" ") + next.lang;
    if (key !== parts.dayKey) {
      parts.dayKey = key;
      const locale = { locale: { language: next.lang } };
      parts.days.replaceChildren(...days.map((d, k) => {
        const day = el("span", `day${k === days.length - 1 ? " today" : ""}`, `<span class="col"><i></i></span><span></span>`);
        day.querySelector("i").style.height = `${Math.max(3, Math.round((d.share / top) * 60))}px`;
        const name = formatDate(locale, d.date, { weekday: "short" });
        day.lastElementChild.textContent = name;
        return day;
      }));
      setAttr(parts.days, "aria-label", [t("card.pocket.hearing.days"), ...days.map((d) => t("card.pocket.hearing.day", {
        day: formatDate(locale, d.date, { weekday: "long" }), value: number(next, Math.round(d.share), 0) }))].join(". "));
    }
    const hasPeak = Number.isFinite(data.peak);
    parts.peak.hidden = !hasPeak;
    setText(parts.peak.firstElementChild, t("card.pocket.hearing.peak"));
    if (hasPeak) setText(parts.peak.lastElementChild, t("card.pocket.sound.db", { value: number(next, data.peak, 0) }));
    const eves = (data.evenings ?? []).filter((e) => Number.isFinite(e.mean));
    parts.evenings.hidden = eves.length === 0;
    parts.eve.toggleAttribute("hidden", eves.length === 0);
    setText(parts.evenings.firstElementChild, t("card.pocket.hearing.evenings"));
    setText(parts.evenings.lastElementChild, "›");
    if (eves.length) drawEvenings(parts.eve, data.evenings, next);
    parts.rows.hidden = !hasPeak && eves.length === 0;
  };
  update(ctx, null);
  return { el: root, update, parts };
}

// Seven columns: the evening's low-high as a line, its mean as a dot, the weekday under it.
function drawEvenings(svg, evenings, ctx) {
  const known = evenings.filter((e) => Number.isFinite(e.min) && Number.isFinite(e.max));
  const lo = Math.min(...known.map((e) => e.min)), hi = Math.max(...known.map((e) => e.max));
  const y = (db) => 6 + (1 - (db - lo) / Math.max(1, hi - lo)) * 40;
  const w = 280 / evenings.length;
  const locale = { locale: { language: ctx.lang } };
  svg.innerHTML = evenings.map((e, k) => {
    const x = (w * (k + 0.5)).toFixed(1);
    const day = formatDate(locale, e.date, { weekday: "narrow" });
    if (!Number.isFinite(e.mean)) return `<text x="${x}" y="62">${day}</text>`;
    return `<line x1="${x}" x2="${x}" y1="${y(e.max).toFixed(1)}" y2="${y(e.min).toFixed(1)}"></line>`
      + `<circle cx="${x}" cy="${y(e.mean).toFixed(1)}" r="3.5"></circle><text x="${x}" y="62">${day}</text>`;
  }).join("");
}
