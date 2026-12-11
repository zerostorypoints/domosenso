// The Ambient pager: where the screen on show sits among the screens (a column on the right edge,
// moved by up and down swipes) and among its own views (a row along the bottom edge, moved by left
// and right swipes). It is part of the app's stage, drawn by the app, in the same place on every
// screen, the ones that bleed too; a page only says how many and which (`views`, `view`, and
// Ambient's `screens`). The column's gutter, --rot-gutter, is set on the stage while it shows, so a
// screen keeps its content clear of it.
export const MAX_DOTS = 12;

export const PAGER_CSS = `
.pager { position: absolute; inset: 0; z-index: 15; pointer-events: none; }
.pg { position: absolute; display: flex; align-items: center; gap: 8px; }
.pg i { width: 8px; height: 8px; border-radius: 4px; background: var(--faint); opacity: .5; flex: none; }
.pg i.cur { opacity: 1; background: var(--text); }
/* The screens: centred in the gutter on the right, half the stage's height. */
.pg-s { flex-direction: column; right: calc(var(--page-edge) + 10px); top: 50%; transform: translateY(-50%); }
.pg-s i.cur { height: 16px; }
/* The views: centred in the bottom inset, under the content. */
.pg-v { left: 50%; bottom: calc((var(--page-edge) - 8px) / 2); transform: translateX(-50%); }
.pg-v i.cur { width: 16px; }
/* On a photo: a translucent pill, the dots white. */
.stage[data-bleed] .pg { background: var(--scrim); border-radius: 12px; }
.stage[data-bleed] .pg-s { padding: 8px 4px; }
.stage[data-bleed] .pg-v { padding: 4px 8px; bottom: calc(var(--page-edge) / 2 - 8px); }
.stage[data-bleed] .pg i { background: var(--on-photo); }
.stage[data-screens] { --rot-gutter: 28px; }
`;

// The dots of n places with `at` current; past MAX_DOTS a window of them around `at`.
export function dotsHtml(n, at) {
  if (!(n > 1)) return "";
  const count = Math.min(n, MAX_DOTS);
  const first = n <= MAX_DOTS || at < 0 ? 0 : Math.min(Math.max(0, at - Math.floor(MAX_DOTS / 2)), n - MAX_DOTS);
  return Array.from({ length: count }, (_, i) => `<i${first + i === at ? ' class="cur"' : ""}></i>`).join("");
}

// The pager's markup for {screens, views}, each {n, at} or null.
export function pagerHtml({ screens = null, views = null } = {}) {
  const s = screens ? dotsHtml(screens.n, screens.at) : "";
  const v = views ? dotsHtml(views.n, views.at) : "";
  return (s ? `<div class="pg pg-s">${s}</div>` : "") + (v ? `<div class="pg pg-v">${v}</div>` : "");
}
