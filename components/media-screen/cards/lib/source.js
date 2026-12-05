// "Naim Uniti Star · TV (Apple TV)" -> "Apple TV": the part a person names the source by.
export function sourceName(full) {
  const part = String(full ?? '').split('·').pop().trim();
  return (part.match(/\(([^)]+)\)/) || [])[1] || part;
}
