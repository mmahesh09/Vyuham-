/** Holt's linear trend with a 95% range: the same method and weights grid as backend/app/forecast.py (`fit`). Needs 3+ values. */
export function holt(y: number[], horizon: number) {
  const grid = Array.from({ length: 19 }, (_, i) => (i + 1) * 0.05);
  let best = { sse: Infinity, a: 0, b: 0, level: 0, trend: 0, errors: [] as number[] };
  for (const a of grid) {
    for (const b of grid) {
      let level = y[0];
      let trend = y[1] - y[0];
      let sse = 0;
      const errors: number[] = [];
      for (let t = 1; t < y.length; t++) {
        const predicted = level + trend;
        const error = y[t] - predicted;
        errors.push(error);
        sse += error * error;
        const next = a * y[t] + (1 - a) * predicted;
        trend = b * (next - level) + (1 - b) * trend;
        level = next;
      }
      if (sse < best.sse) best = { sse, a, b, level, trend, errors };
    }
  }
  const { a, b, level, trend, errors } = best;
  const mean = errors.reduce((s, e) => s + e, 0) / errors.length;
  const sigma = Math.sqrt(errors.reduce((s, e) => s + (e - mean) ** 2, 0) / (errors.length - 1));
  return Array.from({ length: horizon }, (_, i) => {
    const h = i + 1;
    const spread = 1.96 * sigma * Math.sqrt(1 + (h - 1) * a ** 2 * (1 + h * b + (h * (2 * h - 1) * b ** 2) / 6));
    const value = level + h * trend;
    return { value, low: value - spread, high: value + spread };
  });
}
