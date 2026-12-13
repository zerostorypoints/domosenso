// Module worker: solves one space off the main thread. Replies with the packed room, its buffers
// transferred, so a 10 000-cell space costs no copy and no stall.
import { roomModes, packRoom, packedTransfer } from "./modes.js";

self.onmessage = ({ data: { key, space, opts } }) => {
  const packed = packRoom(roomModes(space, opts));
  self.postMessage({ key, packed }, packedTransfer(packed));
};
