/** The stocks the homepage chart may ask for. The route refuses anything else, so it can't be used as an open proxy. */
export const STOCKS = [
  { symbol: "RELIANCE", name: "Reliance" },
  { symbol: "TCS", name: "TCS" },
  { symbol: "INFY", name: "Infosys" },
] as const;

export type StockSymbol = (typeof STOCKS)[number]["symbol"];

/** One trading day. Days still to come have a forecast and its range instead of a price. */
export type MarketDay = { day: string; price: number | null; volume: number | null; forecast: number | null; low: number | null; high: number | null };

export type Market = { price: number; change: number; asOf: number; days: MarketDay[] };
