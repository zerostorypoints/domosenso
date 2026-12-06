// Media's Week view (SPEC-068): this week's listening against last week's, from the media screen's
// totals (sensor.<prefix>_listening, lib/listening.js listeningWeek):
//   - this week's hours large, last week's beside it ("34 h, 29 h last week"), the tracks under them;
//   - a row per source, the largest first, in the media screen's fixed colour (lib/media-screen/
//     accents.js), its bar against the largest, last week's behind it in a lighter tint; a row opens
//     that source's trend sheet (30 days);
//   - this week's genres (the media screen's genre lookup), five at most, each a bar against the largest;
//   - the quality shares as one bar with words;
//   - when you listen: 24 bars of the week's listening by hour of day.
//
//   renderWeek(ctx) -> {el, update(ctx, week)}      week = listeningWeek(...) | null

import { el, number, pluralOf, setAttr, setText } from "./page-kit.js";

export const STYLE = `
  .media .week[hidden], .media .week [hidden] { display: none; }
  .media .week .box { margin-top: 12px; padding: 14px; border-radius: 18px; background: var(--card); border: 1px solid var(--line); }
  .media .week .big { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; }
  .media .week .big b { font-size: 40px; font-weight: 700; letter-spacing: -1px; font-variant-numeric: tabular-nums; }
  .media .week .big span { font-size: 15px; color: var(--mut); }
  .media .week .tracks { margin-top: 2px; font-size: 13px; color: var(--mut); }
  .media .week .src { display: grid; grid-template-columns: minmax(64px, auto) minmax(0, 1fr) auto; align-items: center; gap: 10px;
                      width: 100%; min-height: 44px; margin: 0; padding: 0; border: 0; background: none; color: var(--fg);
                      font: inherit; font-size: 14.5px; text-align: left; cursor: pointer; }
  .media .week .src .name { font-weight: 600; overflow-wrap: break-word; }
  .media .week .src .bar { position: relative; height: 10px; border-radius: 5px; }
  .media .week .src .bar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 5px; }
  .media .week .src .bar i.last { opacity: .3; }
  .media .week .src.genre { cursor: default; }
  .media .week .src .h { color: var(--mut); font-variant-numeric: tabular-nums; }
  .media .week h4 { margin: 0 0 10px; font-size: 15px; font-weight: 650; }
  .media .week .qbar { display: flex; height: 10px; border-radius: 5px; overflow: hidden; background: var(--chip); }
  .media .week .qbar i { display: block; height: 100%; }
  .media .week .qtext { margin-top: 8px; font-size: 12.5px; color: var(--mut); overflow-wrap: break-word; }
  .media .week .clock { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); align-items: end; gap: 2px; height: 64px; }
  .media .week .clock i { display: block; min-height: 2px; border-radius: 2px 2px 0 0; background: var(--acc); }
  .media .week .hours { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px; color: var(--mut); }
  .media .week .say { color: var(--mut); font-size: 15px; margin: 28px 0; text-align: center; }
  .media .week button:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
`;

// The media screen's quality tones, in its order (the screen draws Hi-res, CD, Lossless, Lossy).
const QUALITY = ["var(--acc)", "var(--ok)", "color-mix(in srgb, var(--acc) 45%, var(--card))", "var(--mut)"];

// Whole hours without a decimal ("34 h"), the rest with one ("14.5 h").
const hoursText = (ctx, h) => number(ctx, h, Math.abs(h - Math.round(h)) < 0.05 ? 0 : 1);

export function renderWeek(ctx) {
  const root = el("div", "week", `
    <div class="box total"><div class="big"><b></b><span class="last"></span></div><div class="tracks"></div><div class="sources"></div></div>
    <div class="box genres"><h4></h4><div class="glist"></div></div>
    <div class="box quality"><h4></h4><div class="qbar"></div><div class="qtext"></div></div>
    <div class="box when"><h4></h4><div class="clock" aria-hidden="true"></div><div class="hours"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div></div>
    <p class="say"></p>`);
  const q = (s) => root.querySelector(s);
  const parts = { ctx, big: q(".big b"), last: q(".big .last"), tracks: q(".tracks"), sources: q(".sources"),
    genres: q(".genres"), glist: q(".glist"), quality: q(".quality"), qbar: q(".qbar"), qtext: q(".qtext"), when: q(".when"), clock: q(".clock"), say: q(".say"),
    total: q(".total"), sourceKey: null };

  const update = (next, week) => {
    parts.ctx = next;
    root.hidden = !week;
    if (!week) return;
    const { t } = next;
    const hasHours = Number.isFinite(week.hours);
    parts.total.hidden = !hasHours && !week.sources.length;
    setText(parts.big, hasHours ? t("card.pocket.week.hours", { value: hoursText(next, week.hours) }) : t("card.pocket.format.none"));
    parts.last.hidden = !Number.isFinite(week.lastWeek);
    if (Number.isFinite(week.lastWeek)) setText(parts.last, t("card.pocket.week.last", { value: hoursText(next, week.lastWeek) }));
    parts.tracks.hidden = !Number.isFinite(week.tracks);
    if (Number.isFinite(week.tracks)) setText(parts.tracks, t(`card.pocket.week.tracks.${pluralOf(next, week.tracks)}`, { count: number(next, week.tracks, 0) }));

    const rows = week.sources.filter((s) => s.hours > 0.05 || s.last > 0.05).sort((a, b) => b.hours - a.hours);
    const top = Math.max(...rows.flatMap((s) => [s.hours, s.last]), 0.001);
    const key = rows.map((s) => `${s.label}:${s.hours.toFixed(2)}:${s.last.toFixed(2)}`).join("|") + next.lang;
    if (key !== parts.sourceKey) {
      parts.sourceKey = key;
      parts.sources.replaceChildren(...rows.map((s) => {
        const row = el("button", "src", `<span class="name"></span><span class="bar"><i class="last"></i><i class="now"></i></span><span class="h"></span>`);
        row.type = "button";
        const name = row.querySelector(".name");
        name.textContent = s.label;
        // The screen's tones are made for a dark background: the name takes some of the text's colour,
        // so it reads in both themes; the bar keeps the tone itself.
        name.style.color = `color-mix(in srgb, ${s.colour} 60%, var(--fg))`;
        for (const [cls, value] of [["last", s.last], ["now", s.hours]]) {
          const bar = row.querySelector(`i.${cls}`);
          bar.style.width = `${((100 * value) / top).toFixed(1)}%`;
          bar.style.background = s.colour;
        }
        const h = t("card.pocket.week.source_hours", { value: hoursText(next, s.hours) });
        row.querySelector(".h").textContent = h;
        setAttr(row, "aria-label", t("card.pocket.week.source_label", { name: s.label, value: h,
          last: t("card.pocket.week.source_hours", { value: hoursText(next, s.last) }) }));
        row.addEventListener("click", () => parts.ctx.openSheet?.({ kind: "trend", entity: s.id, title: s.label, digits: 1, range: "30d" }));
        return row;
      }));
    }

    const genres = (week.genres || []).slice(0, 5);
    parts.genres.hidden = genres.length === 0;
    setText(parts.genres.querySelector("h4"), t("card.pocket.week.genres"));
    const gtop = Math.max(...genres.map((g) => g.hours), 0.001);
    parts.glist.replaceChildren(...genres.map((g) => {
      const row = el("div", "src genre", `<span class="name"></span><span class="bar"><i class="now"></i></span><span class="h"></span>`);
      row.querySelector(".name").textContent = g.label;
      const bar = row.querySelector("i.now");
      bar.style.width = `${((100 * g.hours) / gtop).toFixed(1)}%`;
      bar.style.background = "var(--acc)";
      row.querySelector(".h").textContent = t("card.pocket.week.source_hours", { value: hoursText(next, g.hours) });
      return row;
    }));

    const quality = week.quality.filter((x) => x.hours > 0.05);
    const qt = quality.reduce((s, x) => s + x.hours, 0);
    parts.quality.hidden = quality.length === 0;
    setText(parts.quality.querySelector("h4"), t("card.pocket.week.quality"));
    parts.qbar.replaceChildren(...quality.map((x, i) => {
      const bar = el("i");
      bar.style.width = `${((100 * x.hours) / qt).toFixed(2)}%`;
      bar.style.background = QUALITY[i % QUALITY.length];
      return bar;
    }));
    setText(parts.qtext, quality.map((x) => t("card.pocket.week.quality_share", { name: x.label,
      value: number(next, Math.round((100 * x.hours) / qt), 0) })).join(" · "));

    const clock = week.clock;
    const any = clock && clock.some((h) => h > 0);
    parts.when.hidden = !any;
    setText(parts.when.querySelector("h4"), t("card.pocket.week.when"));
    if (any) {
      const most = Math.max(...clock);
      parts.clock.replaceChildren(...clock.map((h) => {
        const bar = el("i");
        bar.style.height = `${Math.max(2, Math.round((h / most) * 64))}px`;
        return bar;
      }));
    }
    const empty = parts.total.hidden && parts.genres.hidden && parts.quality.hidden && parts.when.hidden;
    parts.say.hidden = !empty;
    setText(parts.say, t("card.pocket.week.empty"));
  };
  update(ctx, null);
  return { el: root, update, parts };
}
