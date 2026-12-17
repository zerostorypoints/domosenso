// All totals, including shared unloads and skipped places, come from Duty's monthly race.
import { artwork, scenes } from "../design/dishwasher-art.js";

export function monthlyPodium({ config, label, element, motion }) {
  let current, outgoing;
  const themes = people => people.map(({ id }) => {
    const scene = config.rewards?.[id]?.scene;
    return scenes.includes(scene) ? scene : "stars";
  });

  // Dialog-local observation includes changes while the user stays on the cycle tab.
  function observe(stats, month) {
    const first = stats.filter(person => person.rank === 1);
    const ids = first.map(person => person.id).sort().join(",");
    if (month !== current?.month || !ids || motion.matches) outgoing = null;
    else if (ids !== current.ids) outgoing = current;
    current = { month, ids, themes: themes(first) };
  }

  function render(race, stats, live, showPerson, lastRecorded) {
    const first = stats.filter(person => person.rank === 1);
    const shared = first.length > 1;
    const heading = !first.length ? label("no_month_claims") :
      !shared ? label("leader", { name: first[0].name }) :
      first.length === 2 ? label("two_leaders", { first: first[0].name, second: first[1].name }) :
      label(first.length === stats.length ? "all_lead" : "tied_leaders");
    const sky = element("div", null, "podium-sky");
    const announcement = element("h3", heading);
    announcement.setAttribute("role", "status");
    const air = element("div", null, "podium-air");
    const steps = element("ol", null, shared ? "steps shared" : "steps");
    steps.setAttribute("aria-label", label("podium"));
    const others = element("ul", null, "also");
    // Keep all co-leaders visible even in larger installations. Long fields wrap below.
    const onStage = shared ? first : stats.filter(p => p.rank && p.rank <= 3);
    if (onStage.length > 4) steps.classList.add("many");
    for (const person of stats) {
      const placed = onStage.includes(person);
      const row = element("li", null, placed ? "step" : null);
      if (person.rank) row.dataset.rank = String(person.rank);
      if (placed) {
        const medal = element("span", String(person.rank), "medal");
        medal.setAttribute("aria-label", label("place", {rank: person.rank}));
        row.append(medal);
      }
      row.append(showPerson(person, placed ? null : person.rank ?? 0));
      if (person.last !== null) row.append(lastRecorded(person.last));
      (placed ? steps : others).append(row);
    }
    sky.append(announcement, air);
    if (onStage.length) sky.append(steps);
    race.append(sky);
    if (others.children.length) race.append(others);

    const previous = live && !motion.matches ? outgoing : null;
    outgoing = null;
    const currentThemes = themes(first);
    const layer = (themes, name) => {
      const canvas = element("canvas", null, name);
      canvas.setAttribute("aria-hidden", "true");
      sky.append(canvas);
      return { canvas, paint: artwork(canvas, themes) };
    };
    const next = layer(currentThemes, "incoming");
    let old = previous && layer(previous.themes, "outgoing");
    let frame;
    const start = performance.now();
    function draw() {
      window.cancelAnimationFrame(frame);
      const progress = old && !motion.matches ? Math.min(1, (performance.now() - start) / 2200) : 1;
      const centre = air.offsetTop + air.offsetHeight * .45;
      next.paint(progress, centre, air.offsetHeight);
      if (!old) return;
      if (progress === 1) {
        old.canvas.remove();
        old = null;
        return;
      }
      old.paint(1, centre, air.offsetHeight);
      old.canvas.style.opacity = String(Math.max(0, 1 - progress * 2.5));
      frame = window.requestAnimationFrame(draw);
    }
    const observer = new ResizeObserver(draw);
    observer.observe(sky);
    motion.addEventListener("change", draw);
    draw();
    return () => {
      observer.disconnect();
      motion.removeEventListener("change", draw);
      window.cancelAnimationFrame(frame);
    };
  }
  return { observe, render };
}
