// A device of a kind this version has no picture of (SPEC-112): a line icon in its place, with the handles of the
// moving picture (widgets/appliance.js) and the still one (widgets/appliance-still.js). Name and state are the caller's words.
import { icon } from "../shell/icons.js";
import { kindOf } from "./appliance-kinds.js";

const CSS = ":host { display: grid; place-items: center; position: relative; width: 100%; height: 100%; container-type: size; pointer-events: none; color: var(--faint); } svg { width: min(46cqw, 46cqh); height: min(46cqw, 46cqh); fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; }";

export function plainPicture(host, machine) {
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.dataset.plain = "";
  el.style.setProperty("--ratio", "1");
  el.attachShadow({ mode: "open" }).innerHTML = `<style>${CSS}</style>${icon(kindOf(machine).icon)}`;
  host.append(el);
  return { update() {}, part() {}, destroy() { el.remove(); } };
}
