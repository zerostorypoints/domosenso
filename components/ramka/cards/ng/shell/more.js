// What a phone's menu keeps behind "More" (shell/rail.js): the other pages, Ambient and Settings, as one sheet. A tap goes there.
import { attentionEntities, attentionItems } from "./pill.js";
import { routine } from "../core/notices.js";
import { railHtml } from "./rail.js";
import { registerSheet } from "./sheets.js";

export const dotsOf = (items) => {
  const dots = new Set(items.map((i) => i.page).filter(Boolean)), routineDots = new Set(dots);
  for (const item of items) if (!routine(item)) routineDots.delete(item.page);
  return { dots, routineDots };
};

registerSheet("more", {
  title: (ctx) => ctx.t("ng.rail.more"),
  mount(host, ctx) {
    let last = null;
    const draw = (c) => {
      const html = `<div class="pages">${railHtml(c, { current: c.route?.page, ...dotsOf(attentionItems(c)), only: "more" })}</div>`;
      if (html !== last) host.innerHTML = last = html;
    };
    draw(ctx);
    return { update: draw, destroy() { host.replaceChildren(); }, entities: attentionEntities(ctx.config) };
  },
});

export const MORE_CSS = `
.pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
.pages button { position: relative; min-width: 0; min-height: 76px; padding: 12px 4px; border: 0; border-radius: var(--r-ctl); background: var(--chip); color: var(--text);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; font: inherit; font-size: var(--t-sub); cursor: pointer; }
.pages button span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pages svg.i { width: 24px; height: 24px; }
.pages [aria-current] { outline: 2px solid var(--text); outline-offset: -2px; }
.pages .dot::after { content: ""; position: absolute; top: 10px; right: calc(50% - 22px); width: 8px; height: 8px; border-radius: 50%; background: var(--alert); }
.pages .dot.routine::after { box-sizing: border-box; border: 1.5px solid var(--muted); background: transparent; }
`;
