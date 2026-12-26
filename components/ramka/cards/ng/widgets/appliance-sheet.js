// The way from a machine's picture, tile or row to the window of its device (widgets/device-sheet.js, SPEC-105).
import { machines } from "./appliance-data.js";
import { KINDS } from "./appliance-kinds.js";
import { openDevice } from "./device-sheet.js";

export { actionsOf } from "./appliance-command.js";
export { keepKeyboard } from "./device-sheet.js";

export function openMachine(ctx, id) {
  // What a page of Ramka controls already is controlled there.
  const m = machines(ctx).find((one) => one.id === id), page = m && KINDS[m.kind].page;
  if (page && m.player && m.player === ctx.config.media?.player) { ctx.go({ page }); return; }
  openDevice(ctx, { machine: id });
}
