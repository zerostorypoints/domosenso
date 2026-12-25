// The page registry. A page is a module the app mounts into its body:
//
//   registerPage(id, {
//     mount(host, ctx, {widget}) -> {update(ctx), destroy(), entities: string[]},
//     title(ctx) -> string,           the header's title (Ambient: the date)
//     sentence(ctx) -> string,        the grey sentence of state under or beside it
//     switch?(ctx) -> [{sub, label, on?}], the page's own view switch in the Dashboard header
//     rail?(ctx) -> [{sub, label, icon, dot?, current}], a page with several entries in the rail, one per
//                                     sub (dot "alert" | "routine"); [] or without it: one entry, ng.rail.<id>
//     watch?(hass) -> string[],       entities the page finds by itself: one that comes, goes or changes
//                                     updates the page and draws the rail and the header again
//     available?(ctx) -> boolean,     false while the card config or the screen's helpers leave the
//                                     page nothing to show (Controls with every device hidden)
//   })
//
// An Ambient screen (`ambient-<id>`) that stands for several, one per sub (pages/ambient-appliances.js), gets the sub:
// title(ctx, sub), views(ctx, sub) and mount(host, ctx, {sub}).
//
// `widget(name | module, host, opts)` mounts a widget (widgets/index.js) through the app, which then
// updates it only when one of its `entities` changed. ctx carries, beside core/context.js:
// route, ui, placement, settings (the store's read), sheet (the open sheet or null), go(route),
// setUi(ui), setOption(key, value), toast({key, icon, text, sub, ms}), latest() (the newest hass, for what must not
// act on an older one).
//
// Only registered pages are reachable: the rail lists them, the Controls entry needs `controls`.
const PAGES = new Map();

export function registerPage(id, page) {
  if (typeof page?.mount !== "function") throw new Error(`page ${id}: mount is missing`);
  PAGES.set(id, page);
}
export const pageOf = (id) => PAGES.get(id) ?? null;
// With a ctx the page must also be available for it: a page that is registered but has nothing to
// show on this screen is absent from the rail, the rotation and the Controls entry.
export function hasPage(id, ctx) {
  const page = PAGES.get(id);
  if (!page) return false;
  return !ctx || typeof page.available !== "function" || page.available(ctx) !== false;
}
// The pages' own finds (`watch`): the ids of every registered page available for ctx.
export const watched = (ctx, hass) => [...PAGES].flatMap(([id, page]) => (page.watch && hasPage(id, ctx) ? page.watch(hass) : []));
// Tests start from an empty registry.
export const clearPages = () => PAGES.clear();
