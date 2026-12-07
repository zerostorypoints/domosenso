// The page registry. A page is a module the app mounts into its body:
//
//   registerPage(id, {
//     mount(host, ctx, {widget}) -> {update(ctx), destroy(), entities: string[]},
//     title(ctx) -> string,           the header's title (Ambient: the date)
//     sentence(ctx) -> string,        the grey sentence of state under or beside it
//     switch?(ctx) -> [{sub, label}], the page's own view switch in the Dashboard header
//   })
//
// `widget(name | module, host, opts)` mounts a widget (widgets/index.js) through the app, which then
// updates it only when one of its `entities` changed. ctx carries, beside core/context.js:
// route, ui, placement, settings (the store's read), sheet (the open sheet or null), go(route),
// setUi(ui), setOption(key, value), toast({key, icon, text, sub, ms}).
//
// Only registered pages are reachable: the rail lists them, the Controls entry needs `controls`.
const PAGES = new Map();

export function registerPage(id, page) {
  if (typeof page?.mount !== "function") throw new Error(`page ${id}: mount is missing`);
  PAGES.set(id, page);
}
export const pageOf = (id) => PAGES.get(id) ?? null;
export const hasPage = (id) => PAGES.has(id);
// Tests start from an empty registry.
export const clearPages = () => PAGES.clear();
