const DAY = 86_400_000;
const LINE = /^(\d{4}-\d{2}-\d{2}),/gm;

/** Moves the sample's dates forward so its newest order is `today` (YYYY-MM-DD). Otherwise "this month" would find nothing. */
export function withRecentDates(csv: string, today: string) {
  const newest = Math.max(...[...csv.matchAll(LINE)].map((m) => Date.parse(m[1])));
  const shift = Math.round((Date.parse(today) - newest) / DAY) * DAY;
  if (!Number.isFinite(shift)) return csv;
  return csv.replace(LINE, (_, date: string) => `${new Date(Date.parse(date) + shift).toISOString().slice(0, 10)},`);
}
