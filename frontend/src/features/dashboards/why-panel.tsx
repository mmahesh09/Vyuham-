"use client";

import { useEffect, useState } from "react";

import { useMutation } from "@tanstack/react-query";

import { axisLabel, formatNumber } from "@/features/charts/build-option";
import type { ChartSpec, ResultRow } from "@/features/charts/chart-spec";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

import { dashboardsApi, type ChartRecord, type Explanation, type ViewQuery } from "./api";

/** Charts "Why did it change?" works on (backend/app/drivers.py): a sum or count over a date, one series, from a dataset. */
export function canExplain(spec: ChartSpec) {
  const agg = spec.metrics[0]?.agg;
  return (
    ["line", "area", "bar"].includes(spec.chartType) && !!spec.groupBy && !!spec.dateBucket && !spec.seriesBy && !spec.sql &&
    (agg === "sum" || agg === "count")
  );
}

/** Segments of the best (or picked) column, largest movers first, as bars from a centre line. */
function Drivers({ x }: { x: Explanation }) {
  const [column, setColumn] = useState(x.best ?? "");
  const dim = x.dimensions.find((d) => d.column === column) ?? x.dimensions[0];
  if (!dim) return null;
  const max = Math.max(...dim.segments.map((s) => Math.abs(s.change)), 1);
  return (
    <div className="mt-3">
      {x.dimensions.length > 1 && (
        <label className="mb-2 flex items-center gap-2 text-[13px] text-muted">
          Split by
          <NativeSelect size="sm" value={dim.column} onChange={(e) => setColumn(e.target.value)} aria-label="Column to split the change by">
            {x.dimensions.map((d) => (
              <NativeSelectOption key={d.column} value={d.column}>
                {d.column}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
      )}
      <ul className="flex flex-col gap-1.5">
        {dim.segments.map((s) => (
          <li key={s.value} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-3 text-[13px]">
            <span className="truncate text-text" title={s.value}>{s.value}</span>
            <span className="relative h-2.5 rounded-full bg-surface-2" aria-hidden>
              <span
                className={cn("absolute inset-y-0 rounded-full", s.change < 0 ? "right-1/2 bg-accent" : "left-1/2 bg-highlight")}
                style={{ width: `${(Math.abs(s.change) / max) * 50}%` }}
              />
            </span>
            <span className="whitespace-nowrap text-right tabular-nums text-muted">
              {s.change > 0 ? "+" : ""}
              {formatNumber(s.change)}
              {s.share !== null && s.share > 0 && <> · {Math.round(s.share * 100)}%</>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "Why did it change?": the period picker, the sentence and the segments that moved. */
export function WhyPanel({ chart, rows, query }: { chart: ChartRecord; rows: ResultRow[]; query: ViewQuery }) {
  const group = chart.spec.groupBy as string;
  const labels = [...new Set(rows.map((r) => String(r[group] ?? "")).filter(Boolean))].sort();
  const [to, setTo] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (toLabel: string | null) =>
      dashboardsApi.explain(chart.id, { to_label: toLabel, date_from: query.from ?? null, date_to: query.to ?? null, filters: query.f ?? {} }),
  });
  const { mutate } = run;
  useEffect(() => mutate(to), [mutate, to]);

  const x = run.data;
  return (
    <section className="mt-4 rounded-lg border border-line p-4" aria-live="polite" aria-label="Why did it change">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
        Compare
        <NativeSelect size="sm" value={to ?? x?.to_label ?? ""} onChange={(e) => setTo(e.target.value)} aria-label="Period to explain">
          {!to && !x && <NativeSelectOption value="">Last complete period</NativeSelectOption>}
          {labels.slice(1).map((l) => (
            <NativeSelectOption key={l} value={l}>
              {axisLabel(l)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {x && <>with {axisLabel(x.from_label)}</>}
      </div>
      {run.isError ? (
        <p className="mt-3 text-[13px] text-accent">{run.error instanceof Error ? run.error.message : "Couldn't explain this change."}</p>
      ) : !x || run.isPending ? (
        <p className="mt-3 text-[13px] text-faint">Looking for what moved…</p>
      ) : (
        <>
          <p className="mt-3 max-w-[72ch] text-[14px] leading-relaxed text-text">{x.sentence}</p>
          <Drivers key={`${x.from_label}-${x.to_label}`} x={x} />
          <p className="mt-3 text-[12px] text-faint">
            Each bar is a segment&apos;s change; % is its share of the total change. Masked and hidden columns are left out.
          </p>
        </>
      )}
    </section>
  );
}
