import type { EChartsCoreOption } from "echarts/core";

import { BRAND } from "./brand";
import { ROW_FIELD, type ChartSpec, type ResultRow } from "./chart-spec";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** ECharts puts a custom tooltip's text into the page as HTML, and these labels come from uploaded data. */
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** The column name a metric produces in query results, e.g. "sum_amount". Matches backend metric_key(). */
export const metricKey = (m: ChartSpec["metrics"][number]) => `${m.agg}_${m.field}`;

/** "2026-10" -> "Oct 26", "2026-10-05" -> "Oct 5", "2026-Q3" and categories unchanged. */
export function axisLabel(v: string) {
  let m = /^(\d{4})-(\d{2})$/.exec(v);
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${m[1].slice(2)}`;
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
  return v;
}

export const formatNumber = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : compact.format(Number(v)));

/** Lighter/transparent version of a "#rrggbb" colour for gradients. */
function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Turn a chart spec + query rows into an ECharts option (line, area, bar, pie).
 * KPI and table charts are rendered as HTML instead (see insight-card.tsx).
 * `highlightLast` paints the final bar/point in the accent colour (the "what changed" point).
 */
/** Chart types that can be split into one series per value of `seriesBy` (the Colour shelf). */
export const SPLITTABLE = new Set<ChartSpec["chartType"]>(["line", "area", "bar", "hbar", "table"]);

/**
 * Rows arrive one per (label, series). Pivot them into labels in query order and one value list per series,
 * with null where a series has no row for a label.
 */
export function pivotSeries(rows: ResultRow[], x: string, s: string, y: string) {
  const labels: string[] = [];
  const names: string[] = [];
  const cells = new Map<string, Map<string, number | null>>();
  for (const r of rows) {
    const label = String(r[x] ?? "");
    const name = String(r[s] ?? "");
    if (!cells.has(label)) {
      labels.push(label);
      cells.set(label, new Map());
    }
    if (!names.includes(name)) names.push(name);
    cells.get(label)!.set(name, r[y] === null || r[y] === undefined ? null : Number(r[y]));
  }
  // Largest series first, so the legend and the colours follow importance.
  const total = (name: string) => labels.reduce((sum, l) => sum + (cells.get(l)!.get(name) ?? 0), 0);
  names.sort((a, b) => total(b) - total(a));
  return { labels, series: names.map((name) => ({ name, values: labels.map((l) => cells.get(l)!.get(name) ?? null) })) };
}

/** Line, area or bar charts with one series per Colour value. Colours come from the theme (SERIES_COLORS). */
function splitOption(spec: ChartSpec, rows: ResultRow[]): EChartsCoreOption {
  const { labels, series } = pivotSeries(rows, spec.groupBy ?? "", spec.seriesBy ?? "", metricKey(spec.metrics[0]));
  const horizontal = spec.chartType === "hbar";
  const isBar = spec.chartType === "bar" || horizontal;
  const categoryAxis = horizontal
    ? { type: "category", data: [...labels].reverse().map(axisLabel), axisLabel: { width: 120, overflow: "truncate" } }
    : { type: "category", data: labels, boundaryGap: isBar, axisLabel: { formatter: axisLabel, hideOverlap: true } };
  const valueAxis = { type: "value", axisLabel: { formatter: (v: number) => compact.format(v) } };
  return {
    grid: { left: 8, right: 8, top: 32, bottom: 4, containLabel: true },
    tooltip: { trigger: "axis", valueFormatter: formatNumber },
    legend: { type: "scroll", top: 0, left: 0, icon: "circle", itemWidth: 8, itemHeight: 8, textStyle: { fontSize: 12 } },
    xAxis: horizontal ? valueAxis : categoryAxis,
    yAxis: horizontal ? categoryAxis : valueAxis,
    series: series.map((s) => ({
      type: isBar ? "bar" : "line",
      name: s.name,
      ...(isBar
        ? { barMaxWidth: horizontal ? 18 : 28, itemStyle: { borderRadius: horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0] } }
        : { smooth: true, showSymbol: labels.length < 3, connectNulls: true, lineStyle: { width: 2 }, ...(spec.chartType === "area" ? { areaStyle: { opacity: 0.12 } } : {}) }),
      data: horizontal ? [...s.values].reverse() : s.values,
    })),
  };
}

export function buildOption(spec: ChartSpec, rows: ResultRow[], { highlightLast = false } = {}): EChartsCoreOption {
  if (spec.seriesBy && spec.groupBy && SPLITTABLE.has(spec.chartType) && spec.chartType !== "table") return splitOption(spec, rows);
  const x = spec.groupBy ?? "";
  const y = metricKey(spec.metrics[0]);
  const labels = rows.map((r) => String(r[x] ?? ""));
  const values = rows.map((r) => (r[y] === null || r[y] === undefined ? null : Number(r[y])));
  const main = spec.color ?? (spec.chartType === "bar" ? BRAND.primary : BRAND.highlight);
  const seriesName = spec.metrics[0].field === ROW_FIELD ? "Rows" : spec.metrics[0].field;

  if (spec.chartType === "pie") {
    return {
      tooltip: { trigger: "item", valueFormatter: formatNumber },
      legend: { orient: "vertical", right: 0, top: "middle", icon: "circle", itemWidth: 8, itemHeight: 8, textStyle: { fontSize: 12 } },
      series: [
        {
          type: "pie",
          name: seriesName,
          center: ["32%", "50%"],
          radius: ["55%", "85%"],
          padAngle: 2,
          itemStyle: { borderRadius: 4 },
          label: { show: false },
          data: rows.map((_, i) => ({
            name: labels[i],
            value: values[i],
            itemStyle: i === 0 ? { color: spec.color ?? BRAND.accent } : undefined,
          })),
        },
      ],
    };
  }

  if (spec.chartType === "funnel") {
    return {
      tooltip: { trigger: "item", valueFormatter: formatNumber },
      series: [
        {
          type: "funnel",
          name: seriesName,
          left: "8%",
          width: "84%",
          sort: "descending",
          gap: 3,
          label: { color: BRAND.text, formatter: "{b}" },
          itemStyle: { borderWidth: 0 },
          data: rows.map((_, i) => ({ name: labels[i], value: values[i] })),
        },
      ],
    };
  }

  if (spec.chartType === "treemap") {
    return {
      tooltip: { valueFormatter: formatNumber },
      series: [
        {
          type: "treemap",
          name: seriesName,
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          width: "100%",
          height: "100%",
          label: { color: BRAND.text, fontSize: 12 },
          itemStyle: { borderColor: "#070504", borderWidth: 2, gapWidth: 2 },
          data: rows.map((_, i) => ({ name: labels[i], value: values[i] })),
        },
      ],
    };
  }

  if (spec.chartType === "gauge") {
    const value = values[0] ?? 0;
    const max = spec.target && spec.target > 0 ? spec.target : Math.max(value * 1.25, 1);
    return {
      series: [
        {
          type: "gauge",
          min: 0,
          max,
          startAngle: 210,
          endAngle: -30,
          progress: { show: true, width: 14, itemStyle: { color: spec.color ?? BRAND.highlight } },
          axisLine: { lineStyle: { width: 14, color: [[1, "rgba(255,255,255,0.08)"]] } },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: { show: false },
          pointer: { show: false },
          anchor: { show: false },
          title: { show: !!spec.target, offsetCenter: [0, "38%"], color: BRAND.faint, fontSize: 12 },
          detail: { valueAnimation: true, offsetCenter: [0, "4%"], fontSize: 30, color: BRAND.text, formatter: (v: number) => compact.format(v) },
          data: [{ value, name: spec.target ? `${Math.round((value / max) * 100)}% of ${compact.format(max)} goal` : "" }],
        },
      ],
    };
  }

  if (spec.chartType === "scatter") {
    const y2 = spec.metrics[1] ? metricKey(spec.metrics[1]) : y;
    return {
      grid: { left: 8, right: 16, top: 16, bottom: 24, containLabel: true },
      tooltip: {
        trigger: "item",
        formatter: (p: { data: [number, number, string] }) => `${escapeHtml(p.data[2])}<br/>${formatNumber(p.data[0])} · ${formatNumber(p.data[1])}`,
      },
      xAxis: { type: "value", name: spec.metrics[0].field, nameLocation: "middle", nameGap: 26, axisLabel: { formatter: (v: number) => compact.format(v) } },
      yAxis: { type: "value", name: spec.metrics[1]?.field, axisLabel: { formatter: (v: number) => compact.format(v) } },
      series: [
        {
          type: "scatter",
          symbolSize: 14,
          itemStyle: { color: main, opacity: 0.85 },
          data: rows.map((r, i) => [Number(r[y] ?? 0), Number(r[y2] ?? 0), labels[i]]),
        },
      ],
    };
  }

  if (spec.chartType === "hbar") {
    // Biggest at the top: ECharts draws category axes bottom-up.
    const order = [...labels.keys()].reverse();
    return {
      grid: { left: 8, right: 24, top: 8, bottom: 4, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: formatNumber },
      xAxis: { type: "value", axisLabel: { formatter: (v: number) => compact.format(v) } },
      yAxis: { type: "category", data: order.map((i) => axisLabel(labels[i])), axisLabel: { width: 120, overflow: "truncate" } },
      series: [
        {
          type: "bar",
          name: seriesName,
          barMaxWidth: 22,
          itemStyle: { borderRadius: [0, 6, 6, 0], color: spec.color ?? BRAND.primary },
          label: { show: true, position: "right", color: BRAND.muted, fontSize: 11, formatter: (p: { value: number }) => compact.format(p.value) },
          data: order.map((i) => values[i]),
        },
      ],
    };
  }

  if (spec.chartType === "combo") {
    const second = spec.metrics[1];
    return {
      grid: { left: 8, right: 8, top: 28, bottom: 4, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: formatNumber },
      legend: { top: 0, right: 0, icon: "circle", itemWidth: 8, itemHeight: 8, textStyle: { fontSize: 12 } },
      xAxis: { type: "category", data: labels, axisLabel: { formatter: axisLabel, hideOverlap: true } },
      yAxis: [
        { type: "value", axisLabel: { formatter: (v: number) => compact.format(v) } },
        { type: "value", splitLine: { show: false }, axisLabel: { formatter: (v: number) => compact.format(v) } },
      ],
      series: [
        { type: "bar", name: seriesName, barMaxWidth: 30, itemStyle: { borderRadius: [6, 6, 0, 0], color: spec.color ?? BRAND.primary }, data: values },
        ...(second
          ? [
              {
                type: "line",
                name: second.field === ROW_FIELD ? "Rows" : second.field,
                yAxisIndex: 1,
                smooth: true,
                showSymbol: false,
                lineStyle: { width: 2.5, color: BRAND.accent },
                itemStyle: { color: BRAND.accent },
                data: rows.map((r) => Number(r[metricKey(second)] ?? 0)),
              },
            ]
          : []),
      ],
    };
  }

  const base = {
    grid: { left: 8, right: 8, top: 16, bottom: 4, containLabel: true },
    tooltip: { trigger: "axis", valueFormatter: formatNumber },
    xAxis: { type: "category", data: labels, boundaryGap: spec.chartType === "bar", axisLabel: { formatter: axisLabel, hideOverlap: true } },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => compact.format(v) } },
  };

  if (spec.chartType === "bar") {
    return {
      ...base,
      series: [
        {
          type: "bar",
          name: seriesName,
          barMaxWidth: 36,
          itemStyle: { borderRadius: [6, 6, 0, 0], color: main },
          data: values.map((v, i) => (highlightLast && i === values.length - 1 ? { value: v, itemStyle: { color: BRAND.accent } } : v)),
        },
      ],
    };
  }

  // line / area
  const area = spec.chartType === "area" || !spec.color;
  return {
    ...base,
    series: [
      {
        type: "line",
        name: seriesName,
        smooth: true,
        showSymbol: values.length < 3,
        connectNulls: true,
        lineStyle: { width: 2.5, color: main },
        itemStyle: { color: main },
        areaStyle: area
          ? {
              color: {
                type: "linear",
                x: 0,
                y: 0,
                x2: 0,
                y2: 1,
                colorStops: spec.color
                  ? [
                      { offset: 0, color: alpha(spec.color, 0.35) },
                      { offset: 1, color: alpha(spec.color, 0) },
                    ]
                  : [
                      { offset: 0, color: "rgba(242,84,91,0.35)" },
                      { offset: 1, color: "rgba(240,122,43,0)" },
                    ],
              },
            }
          : undefined,
        data: values,
        markPoint:
          highlightLast && values.length
            ? { symbol: "circle", symbolSize: 10, itemStyle: { color: BRAND.accent }, data: [{ coord: [labels.length - 1, values[values.length - 1]] }] }
            : undefined,
      },
    ],
  };
}

type ForecastPoints = { points: { label: string; value: number; low: number; high: number }[]; anomalies: string[] };
type LineSeries = { data: (number | null)[]; lineStyle?: { color?: string }; markPoint?: unknown };

/**
 * A line or area option from buildOption, continued with a forecast: a dashed line for the expected values,
 * dotted lines for the 95% range, and the past points the model found unusual marked on the actual line.
 */
export function withForecast(option: EChartsCoreOption, fc: ForecastPoints): EChartsCoreOption {
  const o = option as { xAxis: { data: string[] }; series: LineSeries[] };
  const past = o.xAxis.data;
  const main = o.series[0];
  const color = main.lineStyle?.color ?? BRAND.highlight;
  const ahead = fc.points.length;
  const last = main.data[past.length - 1] ?? null;
  // Each forecast line starts at the last actual point, so it joins the chart instead of floating after it.
  const continued = (pick: (p: ForecastPoints["points"][number]) => number) => [
    ...Array<null>(Math.max(0, past.length - 1)).fill(null),
    last,
    ...fc.points.map(pick),
  ];
  const unusual = fc.anomalies.map((a) => past.indexOf(a)).filter((i) => i >= 0);
  const edge = { type: "line", symbol: "none", smooth: true, silent: true, lineStyle: { width: 1, type: "dotted", color } };
  return {
    ...option,
    xAxis: { ...o.xAxis, data: [...past, ...fc.points.map((p) => p.label)] },
    series: [
      {
        ...main,
        data: [...main.data, ...Array<null>(ahead).fill(null)],
        markPoint: unusual.length
          ? { symbol: "circle", symbolSize: 9, itemStyle: { color: BRAND.accent }, label: { show: false }, data: unusual.map((i) => ({ name: "Unusual", coord: [i, main.data[i]] })) }
          : main.markPoint,
      },
      { ...edge, name: "Low (95%)", data: continued((p) => p.low) },
      { ...edge, name: "High (95%)", data: continued((p) => p.high) },
      { type: "line", name: "Forecast", symbol: "none", smooth: true, lineStyle: { width: 2, type: "dashed", color }, itemStyle: { color }, data: continued((p) => p.value) },
    ],
  };
}
