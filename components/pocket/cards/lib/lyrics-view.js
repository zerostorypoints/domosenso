// Media's Lyrics view (SPEC-068): the playing track's synced lines from LRCLIB, as the media screen
// shows them (lib/media-screen/lyrics.js: a line becomes current 0.8 s before its stamp, a long gap
// counts down with dots), the current line large in the accent, the past ones muted, the view
// following the song; a tap on a line seeks there when the player can seek. With a translation
// (lib/lyrics.js translateLyrics) each line's translation sits under it, labelled.
//
//   renderLyrics(ctx, {seek(seconds)}) -> {el, update(ctx, view), tick(view), parts}
//   view = {track, key, state, position (s, null when unknown), offset (s), translation?: {status,
//           lines}, canSeek}
//   status words: looking, none (not found), instrumental, error (as the media screen says them)

import { lyricAt } from "./media-screen/lyrics.js";
import { el, setAttr, setText } from "./page-kit.js";

export const STYLE = `
  .media .lyrics[hidden], .media .lyrics [hidden] { display: none; }
  .media .lyrics { padding: 6px 4px 0; }
  .media .lyrics .say { color: var(--mut); font-size: 15px; margin: 28px 0; text-align: center; }
  /* The lines scroll in their own box, so the title, the views and the player row stay in sight
     while the song moves on (the page itself does not jump). */
  .media .lyrics .lines { position: relative; display: flex; flex-direction: column; gap: 2px; overflow-y: auto;
                          overscroll-behavior: contain; min-height: 200px;
                          max-height: calc(100dvh - var(--kiosk-header-height, var(--header-height, 56px)) - 400px); }
  .media .lyrics .ln { display: block; width: 100%; min-height: 44px; margin: 0; padding: 6px 2px; border: 0; background: none;
                       text-align: left; font: inherit; color: var(--mut); font-size: 19px; line-height: 1.3;
                       overflow-wrap: break-word; cursor: default; transition: color .25s, font-size .25s; }
  .media .lyrics.seek .ln { cursor: pointer; }
  .media .lyrics .ln.past { opacity: .6; }
  .media .lyrics .ln.now { color: var(--fg); font-size: 26px; font-weight: 650; }
  .media .lyrics .ln i { display: block; font-size: 14.5px; font-style: italic; color: var(--mut); margin-top: 2px; }
  .media .lyrics .ln.now i { color: var(--acc); font-size: 16px; font-weight: 500; }
  .media .lyrics .count { font-size: 22px; letter-spacing: 6px; color: var(--acc); min-height: 28px; padding: 0 2px; }
  .media .lyrics .credit { font-size: 12px; color: var(--mut); margin: 16px 2px 8px; }
  .media .lyrics button:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
`;

export function renderLyrics(ctx, { seek } = {}) {
  const root = el("div", "lyrics", `<p class="say"></p><div class="count" aria-hidden="true"></div><div class="lines"></div><p class="credit"></p>`);
  const parts = { ctx, key: null, rows: [], current: -2, say: root.querySelector(".say"), count: root.querySelector(".count"),
    lines: root.querySelector(".lines"), credit: root.querySelector(".credit"), view: null };

  const build = (view) => {
    const lines = view.state?.lines ?? [];
    const translated = view.translation?.status === "done" ? view.translation.lines : null;
    const key = `${view.key}#${lines.length}#${translated ? "t" : ""}`;
    if (key === parts.key) return;
    parts.key = key;
    parts.current = -2;
    parts.rows = lines.map((line, i) => {
      const row = el("button", "ln");
      row.type = "button";
      row.append(document.createTextNode(line.text));
      if (translated?.[i]) {
        const under = el("i");
        under.textContent = translated[i];
        row.append(under);
      }
      row.addEventListener("click", () => {
        if (parts.view?.canSeek) seek?.(Math.max(0, line.t - (parts.view.offset ?? 0)));
      });
      return row;
    });
    parts.lines.replaceChildren(...parts.rows);
  };

  const tick = (view = parts.view) => {
    if (!view || !parts.rows.length) return;
    const lines = view.state.lines;
    const at = view.position == null ? null : view.position + (view.offset ?? 0);
    const { i, count } = at == null ? { i: -1, count: 0 } : lyricAt(lines, at);
    setText(parts.count, "•".repeat(count));
    if (i === parts.current) return;
    const before = parts.current;
    parts.current = i;
    parts.rows.forEach((row, k) => {
      row.classList.toggle("now", k === i);
      row.classList.toggle("past", k < i);
    });
    // Follow the song: the current line to the middle of the lines' box, without a slide on the first.
    if (i >= 0 && root.isConnected) {
      const row = parts.rows[i];
      const top = row.offsetTop - (parts.lines.clientHeight - row.offsetHeight) / 2;
      parts.lines.scrollTo?.({ top: Math.max(0, top), behavior: before === -2 ? "auto" : "smooth" });
    }
  };

  const update = (next, view) => {
    parts.ctx = next;
    parts.view = view;
    const { t } = next;
    const status = view?.state?.status ?? "looking";
    const found = status === "found";
    root.classList.toggle("seek", !!view?.canSeek);
    parts.say.hidden = found;
    parts.count.hidden = !found;
    parts.lines.hidden = !found;
    setText(parts.say, view ? t(`card.pocket.lyrics.${status}`) : t("card.pocket.lyrics.nothing"));
    if (found) build(view);
    for (const row of parts.rows) setAttr(row, "tabindex", view?.canSeek ? "0" : "-1");
    const credit = [found ? t("card.pocket.lyrics.source") : ""];
    if (view?.translation?.status === "done") credit.unshift(t("card.pocket.lyrics.machine"));
    if (view?.translation?.status === "working") credit.unshift(t("card.pocket.lyrics.translating"));
    if (view?.translation?.status === "same") credit.unshift(t("card.pocket.lyrics.same"));
    if (view?.translation?.status === "error") credit.unshift(t("card.pocket.lyrics.translate_error"));
    setText(parts.credit, credit.filter(Boolean).join(" · "));
    parts.credit.hidden = !credit.some(Boolean);
    if (found) tick(view);
  };
  update(ctx, null);
  return { el: root, update, tick, parts };
}
