"use client";

import { scaleLinear, scalePoint } from "d3-scale";
import { area, curveMonotoneX, line } from "d3-shape";
import { useEffect, useRef, useState } from "react";

import type { AnomalyPoint, AnomalyResult } from "./platform-api";

const H = 150;
const M = { top: 10, right: 12, bottom: 20, left: 48 };
const fmt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, notation: "compact" });
/** Labels are ISO dates or date-times; show the date part. */
const day = (label: string) => label.slice(0, 10);

/** Width of the box, kept up to date: the chart draws at its real width so the text stays crisp. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * An anomaly check's history: the watched value, the value the model expected with its usual range as a band,
 * and the points outside the range marked. d3 computes the scales and paths; React renders them.
 */
export function AnomalyChart({ data }: { data: AnomalyResult }) {
  const [ref, width] = useWidth();
  const pts = data.series;
  const spread = data.spread ?? 0;
  const learned = pts.some((p) => p.expected != null);
  const newest = pts[pts.length - 1];

  const summary = learned
    ? `Latest ${fmt.format(newest.value)}, usual range ${fmt.format(data.low ?? 0)} to ${fmt.format(data.high ?? 0)}. ${pts.filter((p) => p.flagged).length} of ${pts.length} points outside their range.`
    : `${pts.length} values so far; the usual range appears once there are enough.`;

  let body: React.ReactNode = null;
  if (width > 0) {
    const x = scalePoint<number>().domain(pts.map((_, i) => i)).range([M.left, width - M.right]);
    const vals = pts.flatMap((p) => [p.value, ...(p.expected != null ? [p.expected - spread, p.expected + spread] : [])]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const y = scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).nice(4).range([H - M.bottom, M.top]);
    const px = (_: AnomalyPoint, i: number) => x(i)!;
    const hasExp = (p: AnomalyPoint) => p.expected != null;
    const band = area<AnomalyPoint>().defined(hasExp).x(px).y0((p) => y(p.expected! - spread)).y1((p) => y(p.expected! + spread)).curve(curveMonotoneX)(pts);
    const expected = line<AnomalyPoint>().defined(hasExp).x(px).y((p) => y(p.expected!)).curve(curveMonotoneX)(pts);
    const actual = line<AnomalyPoint>().x(px).y((p) => y(p.value)).curve(curveMonotoneX)(pts);

    body = (
      <svg width={width} height={H} role="img" aria-label={summary} className="block">
        {y.ticks(4).map((t) => (
          <g key={t}>
            <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--faint)" className="tabular-nums">
              {fmt.format(t)}
            </text>
          </g>
        ))}
        {band && <path d={band} fill="var(--muted)" fillOpacity={0.14} />}
        {expected && <path d={expected} fill="none" stroke="var(--muted)" strokeDasharray="3 3" strokeWidth={1} />}
        {actual && <path d={actual} fill="none" stroke="var(--text)" strokeOpacity={0.85} strokeWidth={1.5} />}
        {pts.map((p, i) =>
          p.flagged || i === pts.length - 1 ? (
            <circle key={i} cx={x(i)} cy={y(p.value)} r={p.flagged ? 4 : 3} fill={p.flagged ? "var(--accent)" : "var(--text)"} stroke="var(--surface)" strokeWidth={1.5}>
              <title>{`${day(p.label)}: ${fmt.format(p.value)}${p.expected != null ? ` (expected about ${fmt.format(p.expected)})` : ""}${p.flagged ? ", unusual" : ""}`}</title>
            </circle>
          ) : null,
        )}
        <text x={M.left} y={H - 4} fontSize={11} fill="var(--faint)">{day(pts[0].label)}</text>
        <text x={width - M.right} y={H - 4} fontSize={11} fill="var(--faint)" textAnchor="end">{day(newest.label)}</text>
      </svg>
    );
  }

  return (
    <figure className="flex flex-col gap-1.5">
      <div ref={ref} style={{ height: H }}>{body}</div>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-faint">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-text/85" aria-hidden /> Actual</span>
        {learned && <span className="flex items-center gap-1.5"><span className="h-2.5 w-3 rounded-[2px] bg-muted/25" aria-hidden /> Usual range</span>}
        {learned && <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-accent" aria-hidden /> Unusual</span>}
      </figcaption>
    </figure>
  );
}
