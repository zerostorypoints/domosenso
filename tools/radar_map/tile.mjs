// MapLibre draws on without a tile that answers 404 or with an empty body, and the map would be saved with a hole.
// So the page fetches every tile through this: a tile that is not there is an error.
export async function wholeTile(url, { get = fetch, signal } = {}) {
  const response = await get(url, { signal });
  const data = response.ok ? await response.arrayBuffer() : null;
  if (!data?.byteLength) throw new Error(`tile ${url}: ${response.ok ? "empty" : response.status}`);
  return data;
}
