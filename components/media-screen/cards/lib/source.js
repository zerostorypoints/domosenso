// "Naim Uniti Star · TV (Apple TV)" -> "Apple TV": the part a person names the source by.
export function sourceName(full) {
  const part = String(full ?? '').split('·').pop().trim();
  return (part.match(/\(([^)]+)\)/) || [])[1] || part;
}

// The home's picture for an app or source without a cover (config source_logos: name -> URL), for the
// first of `names` it has one for; names compare without case. Trademarks are the home's own files.
export function logoFor(logos, ...names) {
  if (!logos || typeof logos !== 'object') return '';
  const byName = new Map(Object.entries(logos).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const name of names) {
    const url = byName.get(String(name ?? '').trim().toLowerCase());
    if (url) return String(url);
  }
  return '';
}
