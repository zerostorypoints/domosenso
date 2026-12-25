// Each value's share in whole per cents that add up to 100: what rounding down leaves goes to the largest remainders.
export function shares(values) {
  const sum = values.reduce((a, b) => a + b, 0);
  if (!(sum > 0)) return values.map(() => 0);
  const exact = values.map((v) => (100 * v) / sum), out = exact.map(Math.floor);
  const left = 100 - out.reduce((a, b) => a + b, 0);
  exact.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, left).forEach(([, i]) => { out[i] += 1; });
  return out;
}
