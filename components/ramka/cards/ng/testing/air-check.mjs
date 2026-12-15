// Look inside the widgets. An empty host still occupies its grid cell.
export function airErrors(root, view, width, height) {
  const errors = [];
  function requireVisible(label, el, numeric = false) {
    const box = el?.getBoundingClientRect();
    if (!el?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
        !box.width || !box.height || box.bottom <= 0 || box.top >= height || box.right <= 0 || box.left >= width ||
        (numeric && !/\d/.test(el.textContent))) errors.push(`expected a visible ${label}`);
  }
  const inside = (host, selector) => root.querySelector(host)?.shadowRoot?.querySelector(selector);
  if (view === "overview") {
    requireVisible("CO₂ reading", inside('[data-go="air"]', ".score b"), true);
  } else if (view === "ambient") {
    requireVisible("Ambient Air value", root.querySelector(".asa-tile .v"), true);
  } else if (view === "dashboard") {
    requireVisible("reading", inside(".air-reads", ".rd .n"), true);
    requireVisible("room", inside(".air-rooms", ".aroom .nm"));
    requireVisible("chart", inside(".air-chart", "svg.ach path.ln"));
  } else {
    errors.push(`unknown Air check: ${view}`);
  }
  return errors;
}
