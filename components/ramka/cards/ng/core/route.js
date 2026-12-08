// A route is "page" or "page/sub"; the page helper holds it as text.
export function parseRoute(s) {
  const text = typeof s === "string" ? s.trim() : "";
  if (!text || text === "unknown" || text === "unavailable") return { page: "home", sub: null };
  const [page, ...rest] = text.split("/");
  return { page, sub: rest.length ? rest.join("/") : null };
}
export const formatRoute = (r) => (r.sub ? `${r.page}/${r.sub}` : r.page);
