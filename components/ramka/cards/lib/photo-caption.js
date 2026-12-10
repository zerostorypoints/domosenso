// The pure part of a photo caption, shared by the classic photo-frame-card and the NG widgets:
// the last `levels` folders of a photo's folder path, outermost first, joined with " › "; "all"
// is the whole path, anything else not a number is 1 (the folder itself).
export function captionFolders(folder, levels) {
  const parts = String(folder || "").split("/").filter(Boolean);
  const n = levels === "all" ? parts.length : Math.max(1, parseInt(levels, 10) || 1);
  return parts.slice(-n).join(" › ");
}
