import { holt } from "@/lib/holt";
import { STOCKS, type Market, type MarketDay } from "@/lib/market";

const HORIZON = 10;
const round = (n: number) => Math.round(n * 100) / 100;
const dayLabel = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

type Chart = {
  chart: { result?: { meta: { regularMarketPrice: number; regularMarketTime: number }; timestamp: number[]; indicators: { quote: { close: (number | null)[]; volume: (number | null)[] }[] } }[] };
};

/** Real NSE prices for the homepage's forecast chart, at most a minute old. */
export async function GET(request: Request) {
  const symbol = new URL(request.url).searchParams.get("symbol");
  if (!STOCKS.some((s) => s.symbol === symbol)) return Response.json({ error: "Unknown stock" }, { status: 400 });
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${symbol}.NS?range=3mo&interval=1d`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Prices answered ${res.status}`);
    const result = ((await res.json()) as Chart).chart.result?.[0];
    if (!result) throw new Error("No prices in the answer");

    const quote = result.indicators.quote[0];
    const { regularMarketPrice, regularMarketTime: asOf } = result.meta;
    const past = result.timestamp.flatMap((t, i) => {
      // The newest day has no close until the exchange settles it: use the current price
      const newest = i === result.timestamp.length - 1 && asOf >= t;
      const close = newest ? regularMarketPrice : quote.close[i];
      return close == null ? [] : [{ at: t, price: round(close), volume: quote.volume[i] || null }];
    });
    if (past.length < 20) throw new Error("Too few prices");

    const days: MarketDay[] = past.map((p) => ({ day: dayLabel(new Date(p.at * 1000)), price: p.price, volume: p.volume, forecast: null, low: null, high: null }));
    const last = past[past.length - 1];
    // The forecast starts at the last price, so the two lines meet
    Object.assign(days[days.length - 1], { forecast: last.price, low: last.price, high: last.price });
    const date = new Date(last.at * 1000);
    for (const f of holt(past.map((p) => p.price), HORIZON)) {
      // Weekdays only; exchange holidays are not known here
      do date.setUTCDate(date.getUTCDate() + 1);
      while (date.getUTCDay() % 6 === 0);
      days.push({ day: dayLabel(date), price: null, volume: null, forecast: round(f.value), low: round(f.low), high: round(f.high) });
    }

    const before = past[past.length - 2].price;
    const market: Market = { price: last.price, change: round((last.price / before - 1) * 100), asOf, days };
    return Response.json(market, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (error) {
    console.error("market prices:", error);
    return Response.json({ error: "Prices aren't available" }, { status: 502 });
  }
}
