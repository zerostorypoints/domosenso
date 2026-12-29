// What the pictures of an oven, a hob, a kettle, a coffee machine, a fridge, a floor heating and a hot water tank have of their own, shared by the moving picture (appliance.js) and the
// still one (appliance-still.js). It moves by CSS alone, transforms and opacity, so the loop of the machines rests meanwhile.
//
// None of it is a reading. A power meter says that a device works: not how hot it is, which zone is on, how far the water is or whether coffee runs.
export const KITCHEN_CSS = `
.oven-in { left: 0; top: 50%; width: 100%; height: auto; aspect-ratio: 4 / 3; transform: translateY(-50%); }
.dish { left: 19%; top: 36%; width: 62%; height: auto; }
.ember { left: 0; width: 100%; height: 34%; }
.ember.top { top: 0; background: var(--app-ember-top); } .ember.bottom { bottom: 0; background: var(--app-ember-bottom); }
.embers, .water, .steam, .bubbles { position: absolute; }
.embers, .bubbles { left: 0; top: 0; width: 100%; height: 100%; }
.water { left: 0; bottom: 0; width: 100%; height: 76%; overflow: hidden; background: var(--app-kettle-water); }
.bubble { width: 7%; aspect-ratio: 1; border-radius: 50%; background: var(--app-bubble); }
.wisp { border-radius: 50%; background: var(--app-wisp); }
/* How full a battery is, behind its glass; its upper edge is a line of light. */
.charge { position: absolute; left: 0; bottom: 0; width: 100%; background: var(--app-charge); transition: height .6s; }
/* The tank is full to just below its dome, and heated from below. */
.water.tank { height: 94%; }
.cable { left: 0; top: 0; width: 100%; height: 100%; }
/* A niche has no edge of its own that a light could fill: it fades out. */
.light.soft { -webkit-mask-image: var(--app-soft); mask-image: var(--app-soft); }
.steam[data-from="spout"] .wisp { left: 38%; top: 34%; width: 52%; height: 52%; }
.steam[data-from="spout"] .wisp:nth-child(2) { left: 14%; top: 12%; width: 62%; height: 56%; }
.steam[data-from="spout"] .wisp:nth-child(3) { left: 0; top: -14%; width: 70%; height: 60%; }
.steam[data-from="cup"] .wisp { left: 26%; top: 30%; width: 42%; height: 66%; }
.steam[data-from="cup"] .wisp:nth-child(2) { left: 40%; top: 6%; }
.steam[data-from="cup"] .wisp:nth-child(3) { left: 20%; top: -14%; }
.steam[data-from="pot"] .wisp { left: 22%; top: 14%; width: 44%; height: 56%; }
.steam[data-from="pot"] .wisp:nth-child(2) { left: 40%; top: 32%; }
.steam[data-from="pot"] .wisp:nth-child(3) { left: 30%; top: -4%; }
`;
// Bubbles where they start, in hundredths of the window, their size and their time.
const BUBBLES = [[16, 1, 2.1, 0], [30, .7, 1.7, .9], [42, 1.2, 2.4, .4], [54, .8, 1.8, 1.3], [66, 1.1, 2.2, .7], [78, .7, 1.6, .2], [24, .6, 1.9, 1.5], [60, .6, 1.5, 1.1]];
export const bubblesHtml = () => BUBBLES.map(([x, size, s, wait], i) => `<i class="bubble" style="left:${x}%;bottom:${4 + (i * 29) % 68}%;--size:${size};--s:${s}s;--wait:-${wait}s"></i>`).join("");
export const steamHtml = () => '<i class="wisp"></i>'.repeat(3);
export const embersHtml = () => '<i class="ember top"></i><i class="ember bottom"></i>';
export const tankEmberHtml = () => '<i class="ember bottom"></i>';

// Only the moving picture has these. They hang on the motion and not on the scene, so what fades out goes on moving; hidden parts (visibility) cost nothing. A bubble starts at the bottom, whatever its place in the still one.
export const KITCHEN_MOVES = `
.bubble { scale: var(--size); }
:host([data-motion="full"]) .bubble { bottom: -4% !important; }
:host([data-motion="full"]) .bubble { animation: bubble var(--s) ease-in var(--wait) infinite; }
:host([data-motion="full"]) [data-from="spout"] .wisp { animation: puff 2.6s linear infinite; }
:host([data-motion="full"]) [data-from="pot"] .wisp, :host([data-motion="full"]) [data-from="cup"] .wisp { animation: waft 5.4s ease-in-out infinite; }
:host([data-motion="full"]) .ember { animation: ember 6s ease-in-out infinite alternate; }
:host([data-motion="full"][data-scene="coil"]) .cable > img { animation: ember 6s ease-in-out infinite alternate; }
:host([data-motion="full"]) .wisp:nth-child(2) { animation-delay: -.9s; } :host([data-motion="full"]) .wisp:nth-child(3) { animation-delay: -1.7s; }
:host([data-motion="full"]) :is([data-from="pot"], [data-from="cup"]) .wisp:nth-child(2) { animation-delay: -1.8s; } :host([data-motion="full"]) :is([data-from="pot"], [data-from="cup"]) .wisp:nth-child(3) { animation-delay: -3.6s; }
:host([data-asleep]) :is(.bubble, .wisp, .ember, .cable > img) { animation-play-state: paused !important; }
@keyframes bubble { 0% { transform: none; opacity: 0; } 12% { opacity: 1; } 88% { opacity: .9; } 100% { transform: translate(30%, -1900%); opacity: 0; } }
@keyframes puff { 0% { transform: translate(24%, 30%) scale(.4); opacity: 0; } 25% { opacity: .9; } 100% { transform: translate(-30%, -46%) scale(1.25); opacity: 0; } }
@keyframes waft { 0% { transform: scale(.55); opacity: 0; } 35% { opacity: .85; } 100% { transform: translate(8%, -16%) scale(1.5); opacity: 0; } }
@keyframes ember { from { opacity: .62; } to { opacity: 1; } }
`;
