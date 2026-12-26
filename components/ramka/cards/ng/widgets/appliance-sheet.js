// The way from a machine's picture, tile or row to the window of its device (widgets/device-sheet.js, SPEC-105).
import { openDevice } from "./device-sheet.js";

export { actionsOf } from "./appliance-command.js";
export { keepKeyboard } from "./device-sheet.js";

export const openMachine = (ctx, id) => openDevice(ctx, { machine: id });
