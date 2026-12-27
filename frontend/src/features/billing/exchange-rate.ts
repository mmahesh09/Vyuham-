export type ExchangeRate = {
  /** Rupees for one US dollar. */
  inr: number;
  /** The day the rate was published, YYYY-MM-DD. */
  date: string;
};

/** Reads a Frankfurter reply; null if it isn't a usable dollar-to-rupee rate. */
export function parseRate(body: unknown): ExchangeRate | null {
  const { base, date, rates } = (body ?? {}) as { base?: unknown; date?: unknown; rates?: { INR?: unknown } };
  const inr = rates?.INR;
  if (base !== "USD" || typeof inr !== "number" || !Number.isFinite(inr) || inr <= 0) return null;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return { inr, date };
}

/** The latest daily reference rate, fetched on the server at most once a day. Null hides the rupee estimates. */
export async function getExchangeRate(): Promise<ExchangeRate | null> {
  try {
    const res = await fetch("https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR", {
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(5000),
    });
    return res.ok ? parseRate(await res.json()) : null;
  } catch {
    return null;
  }
}
