"use client";

import { useTheme } from "next-themes";
import { useEffect, useMemo, useState } from "react";

import { EChartsComposedChart } from "@/components/evilcharts/charts/echarts-composed-chart";
import { STOCKS, type Market, type StockSymbol } from "@/lib/market";

const REFRESH = 60_000;
const ORANGE = "#f76b15";
/* Keys starting with "__" stay out of the chart's tooltip: they only draw the range. */
const CONFIG = {
  volume: { label: "Volume", colors: { light: ["#c9c9c4"], dark: ["#4a4a50"] } },
  price: { label: "Close, ₹", colors: { light: [ORANGE], dark: [ORANGE] } },
  forecast: { label: "Forecast, ₹", colors: { light: [ORANGE], dark: [ORANGE] } },
  __low: { label: "", colors: { light: [ORANGE], dark: [ORANGE] } },
  __range: { label: "", colors: { light: [ORANGE], dark: [ORANGE] } },
};
const HIDDEN_LINE = { stack: "range", symbol: "none", silent: true, z: 1, emphasis: { disabled: true }, lineStyle: { opacity: 0 } };
const rupees = (n: number) => n.toLocaleString("en-IN", { style: "currency", currency: "INR" });

/** Real NSE prices with Vyuham's own forecast method on top (lib/holt.ts). */
export default function MarketChart() {
  const light = useTheme().resolvedTheme === "light";
  const [symbol, setSymbol] = useState<StockSymbol>("RELIANCE");
  const [got, setGot] = useState<{ symbol: StockSymbol; market: Market | null } | null>(null);

  useEffect(() => {
    let live = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/market?symbol=${symbol}`);
        if (!res.ok) throw new Error();
        const market = (await res.json()) as Market;
        if (live) setGot({ symbol, market });
      } catch {
        // Keep the last good prices on screen; only say so when there are none
        if (live) setGot((was) => (was?.symbol === symbol && was.market ? was : { symbol, market: null }));
      }
    };
    void load();
    const timer = setInterval(load, REFRESH);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [symbol]);

  const loading = got?.symbol !== symbol;
  const market = loading ? null : got.market;
  const rows = useMemo(() => (market?.days ?? []).map((d) => ({ ...d, __low: d.low, __range: d.high !== null && d.low !== null ? d.high - d.low : null })), [market]);
  const options = useMemo(() => {
    const top = Math.max(1, ...rows.map((r) => r.volume ?? 0));
    const label = { color: light ? "#5f5f66" : "#a1a1aa", fontSize: 11 };
    return {
      grid: { left: 0, right: 4, top: 12, bottom: 4, containLabel: true },
      // Price on the left; volume on a hidden scale five times its peak, so the bars stay low
      yAxis: [
        { type: "value", scale: true, splitNumber: 4, axisLabel: { ...label, formatter: (v: number) => v.toLocaleString("en-IN") }, splitLine: { lineStyle: { color: light ? "#dededa" : "#29292d" } } },
        { type: "value", show: false, min: 0, max: top * 5 },
      ],
    };
  }, [rows, light]);

  const name = STOCKS.find((s) => s.symbol === symbol)?.name;
  return (
    <div className="d-card d-market">
      <div className="d-market__pick" role="group" aria-label="Stock">
        {STOCKS.map((s) => (
          <button key={s.symbol} type="button" aria-pressed={s.symbol === symbol} onClick={() => setSymbol(s.symbol)}>
            {s.name}
          </button>
        ))}
      </div>
      <p className="d-market__price">
        <b>{market ? rupees(market.price) : "\u00a0"}</b>
        {market && (
          <span data-up={market.change >= 0 || undefined}>
            {market.change > 0 ? "+" : ""}
            {market.change.toFixed(2)}% on the day
          </span>
        )}
      </p>
      <div className="d-market__plot" role="img" aria-label={market ? `${name}: three months of daily closing prices and volume, then a ten-day forecast inside its range.` : "Loading prices"}>
        {!loading && !market ? (
          <p>Live prices aren’t available right now. They’ll be back within a few minutes.</p>
        ) : (
          <EChartsComposedChart data={rows} config={CONFIG} xDataKey="day" className="h-full w-full" curveType="linear" isLoading={loading} chartOptions={loading ? undefined : options}>
            <EChartsComposedChart.Grid />
            <EChartsComposedChart.XAxis dataKey="day" hideDots />
            <EChartsComposedChart.YAxis hideDots />
            <EChartsComposedChart.Tooltip position="fixed" />
            <EChartsComposedChart.Bar dataKey="volume" radius={2} barProps={{ yAxisIndex: 1 }} />
            <EChartsComposedChart.Line dataKey="__low" lineProps={HIDDEN_LINE} />
            <EChartsComposedChart.Line dataKey="__range" lineProps={{ ...HIDDEN_LINE, areaStyle: { color: ORANGE, opacity: 0.2 } }} />
            <EChartsComposedChart.Line dataKey="price" strokeVariant="solid" />
            <EChartsComposedChart.Line dataKey="forecast" strokeVariant="dashed" />
          </EChartsComposedChart>
        )}
      </div>
      <p className="d-key">
        <span>Close</span>
        <span data-next>Forecast and its range</span>
        <span data-volume>Volume</span>
      </p>
      <p className="d-market__note">
        {market && `NSE, ${new Date(market.asOf * 1000).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST. `}
        Prices from Yahoo Finance. The forecast follows the trend only and isn’t investment advice.
      </p>
    </div>
  );
}
