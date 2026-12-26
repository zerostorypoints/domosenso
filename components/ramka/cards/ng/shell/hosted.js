// Another component's Lovelace card inside a page (floorplan-card, audio-sensor's ambient-wave-card).
// The card is created as Home Assistant creates it (window.loadCardHelpers().createCardElement), once
// its custom element is defined; it gets every hass the page gets. A card that is not installed (its
// element not defined after `wait` ms), or one that throws on its config, leaves the `empty` line in
// its place, never an error card or a JS error; a card defined later still replaces the line.
// Home Assistant's createCardElement does not throw on a config the card rejects: it returns its own
// error card (hui-error-card). An element that is not the card asked for is that failure too.
// `onFail` is told when the card could not be created (its config or its hass setter threw), so the
// caller may draw its own fallback in place of the empty line.
//
//   mountHosted(host, type, config, hass, {empty?: text, wait?: ms, onFail?: () => void, props?: {}}) -> {update(hass, props?), destroy()}
// `props` are set on the card as its properties, before its hass. A card that throws later leaves the empty line too: the page goes on.
const WAIT_MS = 3000;

export function mountHosted(host, type, config, hass, { empty = "", wait = WAIT_MS, onFail, props = {} } = {}) {
  const name = String(type ?? "").replace(/^custom:/, "");
  let card = null, line = null, dead = false, timer = null;

  const showEmpty = () => {
    if (dead || card || line) return;
    line = document.createElement("div");
    line.className = "hosted-empty";
    line.textContent = empty;
    host.append(line);
  };

  async function create() {
    const full = { ...(config ?? {}), type };
    let el;
    try {
      const helpers = typeof window.loadCardHelpers === "function" ? await window.loadCardHelpers() : null;
      if (dead) return;
      if (helpers?.createCardElement) el = helpers.createCardElement(full);
      else { el = document.createElement(name); el.setConfig?.(full); }
      if (el?.localName !== name) throw new Error(`not ${name}`);
      // A card whose hass setter throws is as broken as one whose config does: the empty line, no JS error.
      Object.assign(el, props);
      el.hass = hass;
    } catch {
      if (dead) return;
      showEmpty();
      onFail?.();
      return;
    }
    if (dead) return;
    clearTimeout(timer);
    line?.remove();
    line = null;
    card = el;
    host.append(card);
  }

  if (!name || !/^[a-z][a-z0-9]*-[a-z0-9-]*$/.test(name)) showEmpty();
  else if (customElements.get(name)) create();
  else {
    timer = setTimeout(showEmpty, wait);
    customElements.whenDefined(name).then(() => { if (!dead) create(); });
  }

  return {
    update(h, more) {
      hass = h;
      if (more) props = { ...props, ...more };
      if (!card) return;
      try {
        if (more) Object.assign(card, more);
        card.hass = h;
      } catch {
        card.remove();
        card = null;
        showEmpty();
      }
    },
    destroy() {
      dead = true;
      clearTimeout(timer);
      card?.remove();
      line?.remove();
      card = line = null;
    },
  };
}
