// The pages on a phone (core/context.js formOf; the design system's "Phone sizes"). On the wall a page fills the screen and its cards
// share the height; on a phone the page is one column that scrolls and every card has the height its content needs. The rules stand
// here in one place, after the pages' own, and only under the shell's data-form: nothing in this file reaches the tablet.
// What a widget changes inside itself stands in the widget, under :host([data-form="phone"]).
// The status page's root is `div.st`: other pages call a state's words `.st` too.
const P = '.stage[data-form="phone"][data-ui="dashboard"]';

export const PHONE_CSS = `
${P} :is(.clim, .ctl > .ctrl:not([hidden]), .air, .cal, div.st, .pl, .amb[data-layout="home"] > .amb-base) {
  display: flex; flex-direction: column; flex-wrap: nowrap; gap: var(--page-gap); height: 100%; min-height: 0; overflow: hidden auto; scrollbar-width: none; overscroll-behavior-y: contain; }
${P} :is(.clim, .ctl > .ctrl, .air, .cal, div.st, .pl, .amb[data-layout="home"] > .amb-base) > * { flex: none; max-height: none; }

/* Climate */
${P} .clim .ccol { gap: var(--page-gap); }
${P} .clim .cchart { flex: none; height: 280px; }
${P} .clim .cpair { gap: var(--page-gap); min-height: 0; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); }

/* Controls: lights are what is reached for most, but the order stays the wall's. */
${P} .ctrl :is(.stack, .rcol) { overflow: visible; gap: var(--page-gap); }
${P} .ctrl .stack > [data-widget] { flex: none; min-height: 0; }
${P} .ctrl [data-machine] { flex: none; min-height: 96px; }

/* Air */
${P} .air .air-col { display: flex; flex-direction: column; gap: var(--page-gap); }
${P} .air .air-top { flex-direction: column; gap: var(--page-gap); }
${P} .air .air-top .vent:not([hidden]) { flex: none; }
${P} .air .air-chart { height: 280px; }
${P}:has(.air[data-orient]) .top h1 { font-size: var(--t-h1); }
${P}:has(.air[data-orient]) .top p { font-size: var(--t-body); }

/* Calendar */
${P} .cal .cal-today { padding: 16px 18px; }
${P} .cal .dd { font-size: var(--v-s); }
${P} .cal .evs { overflow: visible; }
${P} .cal .tev { grid-template-columns: 64px 4px minmax(0, 1fr); column-gap: 12px; padding: 12px 0; }
${P} .cal .tev b { font-size: var(--t-lead); }
${P} .cal .ct { flex-wrap: wrap; }
${P} .cal .legend { flex-wrap: wrap; gap: 4px 14px; }
${P} .cal .wd { flex: none; min-height: 52px; padding: 8px 0; }
${P} .cal .wd .e { white-space: normal; align-items: baseline; }

/* Appliances: beside the picture of a room's one device a state of two words rather gets smaller than it takes a second line. */
${P} .apl[data-count="1"][data-words="beside"] .say:has(> .pw:not([hidden])) > .big { font-size: max(var(--t-title), min(var(--most), calc(100cqw / var(--whole)))); }

/* Status: two in a row upright, four on its side; the tiles measure themselves, so their rows have a height. */
${P} div.st { grid-template: none !important; }
${P} div.st .st-sec { grid-template-rows: auto auto; }
${P} div.st .st-grid { grid-template-columns: repeat(auto-fill, minmax(min(46%, 160px), 1fr)) !important; grid-template-rows: none !important; grid-auto-rows: 132px; gap: var(--page-gap); }
${P} div.st .stile[data-flow="advice"] .sv { font-size: var(--v-xs); white-space: normal; overflow: visible; }

/* Plants: one under another, all of them. */
${P} .pl .pl-grid { flex: none; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)) !important; grid-template-rows: none !important; gap: var(--page-gap); }
${P} .pl .pn :is(b, .rmn) { white-space: normal; }
${P} .pl .pic { width: 64px; height: 64px; }
${P} .pl svg.ml { flex: none; height: 84px; }
${P} .pl svg.ml:empty, ${P} .pl svg.ml:empty + .ft { display: none; }
${P} .pl .hydro { flex: none; margin-top: 10px; }

/* Energy: the day's counters and the battery one under another; the list of devices is as long as it is. */
${P} .enp { gap: var(--page-gap); }
${P} .enp .etop { gap: var(--page-gap); grid-template-columns: minmax(0, 1fr); }
${P} .enp .emain { flex: none; height: 280px; }
${P} .enp .elast { flex-direction: column; gap: var(--page-gap); }
${P} .enp .elast > [data-card] { flex: none; }
${P} .enp .elast > [data-card="battery"] { --energy-part-min: 170px; min-height: 170px; }
${P} .enp .elast { --energy-kv-flow: row; --energy-kv-columns: repeat(auto-fit, minmax(110px, 1fr)); }
/* On its side "Now" has the height for its upright form, in which nothing is small or left out. */
${P}:not([data-upright]) .enp .enow1 { flex: none; height: 700px; }
${P} .enp .edev { flex: none; min-height: 100%; --energy-button: 44px; }
${P} .enp .efor { --energy-button: 44px; }

/* Music: the page scrolls when cover, title and buttons need more than the screen has. */
${P} .mus { overflow: hidden auto; scrollbar-width: none; }
${P} .mus > [data-view]:not([hidden]) { height: auto; min-height: 100%; }

/* Weather: every word in the size of the other pages; the days keep their row, the hours take the lines they need. */
${P} .wx-host { overflow: hidden auto; scrollbar-width: none; }
${P} .wx-host .wx-shell:has(> .wx-page) { container-type: inline-size; height: auto; }
${P} .wx-host .wx-page { display: flex; flex-direction: column; height: auto; gap: var(--page-gap); }
${P} .wx-host .wx-week { gap: 6px; }
${P} .wx-host .wx-week [data-day] { gap: 8px; padding: 14px 0; touch-action: pan-y; }
${P} .wx-host .wx-heading { font-size: var(--t-body); }
${P} .wx-host :is(.wx-heading span, .wx-line span, .wx-footer, .wx-date, .wx-amount, .wx-slot, .wx-night small, .wx-week .wx-label) { font-size: var(--t-cap); }
${P} .wx-host :is(.wx-day, .wx-line) { font-size: var(--t-body); }
${P} .wx-host .wx-hi { font-size: var(--v-s); }
${P} .wx-host .wx-night { font-size: var(--t-lead); }
${P} .wx-host .wx-symbol { font-size: var(--v-s); }
${P} .wx-host .wx-detail { display: block; padding: 12px 14px; }
${P} .wx-host .wx-line { gap: 4px 12px; flex-wrap: wrap; }
${P} .wx-host .wx-line strong { gap: 10px; }
${P} .wx-host .wx-line button { min-height: 44px; padding: 0 16px; }
${P} .wx-host .wx-hours { gap: 8px 4px; padding-top: 12px; }
${P} .wx-host .wx-slot { grid-template-rows: 40px auto; gap: 4px; }
${P}[data-upright] .wx-host .wx-hours { grid-template-columns: repeat(6, minmax(0, 1fr)); }
${P}[data-upright] .wx-host .wx-long { display: none; }
${P}[data-upright] .wx-host .wx-short { display: inline; }
${P}[data-upright] .wx-host .wx-night { flex-direction: column; gap: 4px; }
${P} .wx-host .wx-footer { flex-wrap: wrap; gap: 2px 12px; }

/* Appliances: on its side the large machines stand under one another too, each as high as its picture and its values need. */
${P}:not([data-upright]) .apl:not([data-many]) { overflow: hidden auto; scrollbar-width: none; }
${P}:not([data-upright]) .apl .row { flex: none; grid-auto-flow: row; grid-auto-columns: auto; grid-template-columns: minmax(0, 1fr); grid-auto-rows: 300px; }
${P}:not([data-upright]) .apl[data-roomy] .row { grid-auto-rows: 460px; }
${P}:not([data-upright]) .apl[data-curves] .row { grid-auto-rows: 372px; }
${P}:not([data-upright]) .apl .apc .big { --most: var(--v-s); }
${P} .apc { --least: var(--t-cap); }
${P} .apc .fact i { font-size: max(.55em, var(--t-cap)); }

/* Settings: a finger's height, and a long word breaks. */
${P} .sets :is(.seg, .ckl) button { min-height: 44px; }
${P} .sets button { white-space: normal; max-width: 100%; }

/* Home */
${P} .amb[data-layout="home"] > .amb-base > [data-area] { width: auto; }
${P} .amb[data-layout="home"] [data-area="climate"] { height: 370px; }
${P} .amb[data-layout="home"] [data-area="air"] { height: 220px; }
${P} .amb[data-layout="home"] .amb-group { display: flex; flex-direction: column; gap: var(--page-gap); height: auto; }
${P} .amb[data-layout="home"] .amb-group > * { flex: none; }
`;
