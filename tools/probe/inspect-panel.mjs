// Operator-side only. Pass the mounted NG element and its already loaded shell/pages.js
// namespace in a trusted staging browser. No navigation, imports, service calls or logging.
export function inspectPanel(card, registry, candidates, env = window) {
  const mounted = card?._page?.id;
  const ctx = card?._ctxNow;
  if (!mounted || !ctx || !card._config?.prefix || !registry.pageOf(mounted)) {
    throw new Error("Select the mounted NG card and its matching page registry");
  }
  const registered = [...new Set([...candidates, mounted])].filter(id => registry.pageOf(id));
  const available = registered.filter(id => registry.hasPage(id, ctx));
  const modules = new Set();
  for (const {name} of env.performance.getEntriesByType("resource")) {
    const url = new URL(name);
    if (url.origin === env.location.origin && /^\/local\/[A-Za-z0-9_./-]+\.m?js$/.test(url.pathname)) {
      modules.add("www/" + url.pathname.slice(7));
    }
  }
  const variant = card.shadowRoot?.querySelector(".tr-wrap") ? "climateTrends"
    : card.shadowRoot?.querySelector(".clim") ? "standard" : "unknown";
  return {dashboard: env.location.pathname.split("/")[1], prefix: card._config.prefix,
    mounted, variant, registered, available, modules: [...modules].sort()};
}
