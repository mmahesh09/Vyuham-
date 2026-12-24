"use client";

import type { EChartsCoreOption } from "echarts/core";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";

import { Panel } from "@/components/app/panel";
import { SegmentedControl } from "@/components/app/segmented-control";
import { toneOf } from "@/components/app/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BRAND, SERIES_COLORS } from "@/features/charts/brand";
import { formatNumber } from "@/features/charts/build-option";
import { useDatasets, type Dataset } from "@/features/datasets/api";
import { formatBytes, usePipelines, useUsage } from "@/features/platform/api";
import { cn } from "@/lib/utils";

/*
 * The charts on /home. Every figure is the workspace's own (datasets, pipelines, /usage/summary); a card with nothing
 * to draw says so instead of drawing an empty chart.
 */

const EChart = dynamic(() => import("@/features/charts/echart").then((m) => m.EChart), { ssr: false });

const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00`).toLocaleDateString(undefined, options);

function CardTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-7 items-center justify-between gap-3">
      <h2 className="text-[14px] font-medium text-text">{children}</h2>
      {action}
    </div>
  );
}

function Nothing({ children }: { children: React.ReactNode }) {
  return <p className="flex flex-1 items-center justify-center py-8 text-center text-[13px] text-faint">{children}</p>;
}

export type KpiBadge = { text: string; tone: "good" | "bad" | "warn" | "default" };

/** One key number: label and badge on top, the figure, one line of context. */
export function KpiCard({ label, value, hint, badge, href, loading }: { label: string; value: React.ReactNode; hint?: React.ReactNode; badge?: KpiBadge | null; href?: string; loading?: boolean }) {
  const body = (
    <>
      <span className="flex min-h-6 items-center justify-between gap-2">
        <span className="truncate text-[13px] text-muted">{label}</span>
        {badge && !loading && (
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums",
              badge.tone === "good" && "bg-success/15 text-success-foreground",
              badge.tone === "bad" && "bg-destructive/15 text-destructive-foreground",
              badge.tone === "warn" && "bg-warning/15 text-warning-foreground",
              badge.tone === "default" && "bg-surface-2 text-muted",
            )}
          >
            {badge.text}
          </span>
        )}
      </span>
      {loading ? <Skeleton className="mt-3 h-7 w-20" /> : <span className="type-kpi mt-3 text-text">{value}</span>}
      <span className="mt-1.5 min-h-[18px] truncate text-[12.5px] text-faint">{!loading && hint}</span>
    </>
  );
  const className = "flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-5";
  return href ? (
    <Link href={href} className={cn(className, "transition-colors hover:border-line-strong")}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

const RANGES = [
  { value: "7", label: "1W", title: "Last 7 days" },
  { value: "30", label: "1M", title: "Last 30 days" },
  { value: "90", label: "3M", title: "Last 90 days" },
  { value: "365", label: "1Y", title: "Last 365 days" },
] as const;
type Range = (typeof RANGES)[number]["value"];

/** Queries per day. Needs usage.view: the API refuses /usage/summary to everyone else. */
export function QueriesCard({ className }: { className?: string }) {
  const [range, setRange] = useState<Range>("30");
  const { data, isPending, isError } = useUsage(Number(range));
  const total = data?.trend.reduce((n, d) => n + d.queries, 0) ?? 0;
  const failed = data?.trend.reduce((n, d) => n + d.errors, 0) ?? 0;

  const option = useMemo<EChartsCoreOption>(() => {
    const trend = data?.trend ?? [];
    return {
      grid: { left: 0, right: 8, top: 12, bottom: 0, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "line", lineStyle: { color: BRAND.faint, type: "dashed" } } },
      xAxis: { type: "category", boundaryGap: false, data: trend.map((d) => dayLabel(d.day, { day: "numeric", month: "short" })), axisLabel: { hideOverlap: true } },
      yAxis: { type: "value", minInterval: 1, splitNumber: 4, splitLine: { lineStyle: { type: "dashed" } } },
      series: [
        {
          name: "Queries",
          type: "line",
          smooth: 0.35,
          smoothMonotone: "x",
          showSymbol: false,
          symbolSize: 8,
          data: trend.map((d) => d.queries),
          lineStyle: { width: 2, color: BRAND.highlight },
          itemStyle: { color: BRAND.highlight },
          areaStyle: { color: BRAND.highlight, opacity: 0.14 },
        },
      ],
    };
  }, [data]);

  return (
    <Panel className={cn("flex min-w-0 flex-col", className)}>
      <CardTitle action={<SegmentedControl label="Period" value={range} onChange={setRange} options={[...RANGES]} />}>Queries</CardTitle>
      {isPending ? (
        <Skeleton className="mt-4 h-[290px]" />
      ) : isError ? (
        <Nothing>Usage couldn&apos;t be loaded.</Nothing>
      ) : (
        <>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
            <span className="type-kpi text-text">{formatNumber(total)}</span>
            <span className={cn("text-[13px]", failed ? "text-destructive-foreground" : "text-faint")}>{failed ? `${formatNumber(failed)} failed` : total ? "None failed" : ""}</span>
          </p>
          {total ? (
            <EChart className="mt-3" height={250} option={option} label={`Queries per day over the last ${range} days: ${total} in total, ${failed} failed.`} />
          ) : (
            <Nothing>No queries in the last {range} days.</Nothing>
          )}
        </>
      )}
    </Panel>
  );
}

const LAYERS = [
  { key: "gold", label: "Gold", color: SERIES_COLORS[0] },
  { key: "silver", label: "Silver", color: SERIES_COLORS[1] },
  { key: "bronze", label: "Bronze", color: SERIES_COLORS[2] },
  { key: null, label: "No layer", color: SERIES_COLORS[3] },
] as const;

/** Datasets by medallion layer: a ring with the total inside, and the same split as a table. */
export function LayersCard({ className }: { className?: string }) {
  const { data, isPending, isError } = useDatasets();
  const layers = useMemo(
    () =>
      LAYERS.map((l) => {
        const own = (data ?? []).filter((d) => (d.layer ?? null) === l.key);
        return { ...l, count: own.length, rows: own.reduce((n, d) => n + d.row_count, 0), bytes: own.reduce((n, d) => n + d.file_size, 0) };
      }).filter((l) => l.count > 0),
    [data],
  );
  const option = useMemo<EChartsCoreOption>(
    () => ({
      tooltip: { trigger: "item" },
      series: [
        {
          type: "pie",
          radius: ["66%", "96%"],
          padAngle: layers.length > 1 ? 2 : 0,
          itemStyle: { borderRadius: 3 },
          label: { show: false },
          data: layers.map((l) => ({ name: l.label, value: l.count, itemStyle: { color: l.color } })),
        },
      ],
    }),
    [layers],
  );

  return (
    <Panel className={cn("flex min-w-0 flex-col", className)}>
      <CardTitle>Datasets by layer</CardTitle>
      {isPending ? (
        <Skeleton className="mt-4 h-[290px]" />
      ) : isError ? (
        <Nothing>Datasets couldn&apos;t be loaded.</Nothing>
      ) : !data.length ? (
        <Nothing>No datasets yet.</Nothing>
      ) : (
        <>
          <div className="relative mx-auto mt-5 w-[176px]">
            <EChart height={176} option={option} label={`Datasets by layer: ${layers.map((l) => `${l.label} ${l.count}`).join(", ")}.`} />
            <p className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="type-kpi text-text">{formatNumber(data.length)}</span>
              <span className="text-[12px] text-faint">Total</span>
            </p>
          </div>
          <table className="mt-6 w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] text-faint [&>th]:pb-2 [&>th]:font-normal">
                <th scope="col">Layer</th>
                <th scope="col" className="text-right">Rows</th>
                <th scope="col" className="text-right">Size</th>
              </tr>
            </thead>
            <tbody>
              {layers.map((l) => (
                <tr key={l.label} className="[&>*]:py-2">
                  <th scope="row" className="text-left font-medium text-text">
                    <span className="mr-2 inline-block size-2.5 rounded-[3px]" style={{ background: l.color }} aria-hidden />
                    {l.label} <span className="font-normal tabular-nums text-faint">{l.count}</span>
                  </th>
                  <td className="text-right tabular-nums text-muted">{formatNumber(l.rows)}</td>
                  <td className="text-right tabular-nums text-muted">{formatBytes(l.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Button variant="outline" className="mt-auto w-full" nativeButton={false} render={<Link href="/data" />}>
            View datasets
          </Button>
        </>
      )}
    </Panel>
  );
}

function BarRow({ label, value, share, color, href }: { label: string; value: string; share: number; color: string; href?: string }) {
  return (
    <li>
      <p className="flex items-baseline justify-between gap-3 text-[13px]">
        {href ? (
          <Link href={href} className="truncate text-muted transition-colors hover:text-text">
            {label}
          </Link>
        ) : (
          <span className="truncate text-muted">{label}</span>
        )}
        <span className="shrink-0 font-medium tabular-nums text-text">{value}</span>
      </p>
      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <span className="block h-full rounded-full" style={{ width: `${share > 0 ? Math.max(share * 100, 1.5) : 0}%`, background: color }} />
      </span>
    </li>
  );
}

/** Pipelines by how their last run ended. */
export function PipelinesCard() {
  const { data, isPending, isError } = usePipelines();
  const total = data?.length ?? 0;
  const succeeded = data?.filter((p) => p.last_status && toneOf(p.last_status) === "success").length ?? 0;
  const failed = data?.filter((p) => p.last_status && toneOf(p.last_status) === "failed").length ?? 0;
  const never = data?.filter((p) => !p.last_status).length ?? 0;
  const other = total - succeeded - failed - never;
  const rows = [
    { label: "Succeeded", n: succeeded, color: "var(--success)" },
    { label: "Failed", n: failed, color: "var(--destructive)" },
    { label: "Not run yet", n: never, color: "var(--faint)" },
    ...(other ? [{ label: "Queued, running or stopped", n: other, color: "var(--warning)" }] : []),
  ];
  return (
    <Panel className="flex min-w-0 flex-col">
      <CardTitle action={<MoreLink href="/pipelines" />}>Pipelines by last run</CardTitle>
      {isPending ? (
        <Skeleton className="mt-4 h-40" />
      ) : isError ? (
        <Nothing>Pipelines couldn&apos;t be loaded.</Nothing>
      ) : !total ? (
        <Nothing>No pipelines yet.</Nothing>
      ) : (
        <ul className="mt-4 flex flex-col gap-4">
          {rows.map((r) => (
            <BarRow key={r.label} label={r.label} value={formatNumber(r.n)} share={r.n / total} color={r.color} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

const WORK = [
  { key: "query_ms", label: "Queries", color: SERIES_COLORS[0] },
  { key: "pipeline_ms", label: "Pipelines", color: SERIES_COLORS[1] },
  { key: "refresh_ms", label: "Refreshes", color: SERIES_COLORS[2] },
] as const;
const seconds = (ms: number) => (ms >= 60_000 ? `${(ms / 60_000).toFixed(1)} min` : `${(ms / 1000).toFixed(1)} s`);

/** Processing time in the last seven days, split by the kind of work. */
export function WorkCard() {
  const { data, isPending, isError } = useUsage(7);
  const total = data?.trend.reduce((n, d) => n + d.query_ms + d.pipeline_ms + d.refresh_ms, 0) ?? 0;
  const option = useMemo<EChartsCoreOption>(() => {
    const trend = data?.trend ?? [];
    return {
      grid: { left: 0, right: 0, top: 8, bottom: 0, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "none" }, valueFormatter: (v: unknown) => seconds(Number(v)) },
      xAxis: { type: "category", data: trend.map((d) => dayLabel(d.day, { weekday: "short" })) },
      yAxis: { type: "value", show: false },
      series: WORK.map((w) => ({ name: w.label, type: "bar", stack: "work", barWidth: 18, data: trend.map((d) => d[w.key]), itemStyle: { color: w.color, borderRadius: 3 } })),
    };
  }, [data]);
  return (
    <Panel className="flex min-w-0 flex-col">
      <CardTitle action={<MoreLink href="/usage" />}>Processing time, 7 days</CardTitle>
      {isPending ? (
        <Skeleton className="mt-4 h-40" />
      ) : isError ? (
        <Nothing>Usage couldn&apos;t be loaded.</Nothing>
      ) : !total ? (
        <Nothing>Nothing ran in the last 7 days.</Nothing>
      ) : (
        <>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
            {WORK.map((w) => (
              <li key={w.key} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-[3px]" style={{ background: w.color }} aria-hidden /> {w.label}
              </li>
            ))}
          </ul>
          <EChart className="mt-2" height={138} option={option} label={`Processing time per day over the last 7 days, ${seconds(total)} in total.`} />
          <p className="mt-2 flex justify-between text-[13px] text-faint">
            Total <span className="font-medium tabular-nums text-text">{seconds(total)}</span>
          </p>
        </>
      )}
    </Panel>
  );
}

/** The datasets holding the most rows, as a share of all rows. */
export function LargestCard() {
  const { data, isPending, isError } = useDatasets();
  const rows = (data ?? []).reduce((n, d) => n + d.row_count, 0);
  const largest: Dataset[] = [...(data ?? [])].sort((a, b) => b.row_count - a.row_count).slice(0, 4);
  return (
    <Panel className="flex min-w-0 flex-col">
      <CardTitle action={<MoreLink href="/data" />}>Largest datasets</CardTitle>
      {isPending ? (
        <Skeleton className="mt-4 h-40" />
      ) : isError ? (
        <Nothing>Datasets couldn&apos;t be loaded.</Nothing>
      ) : !rows ? (
        <Nothing>No rows yet.</Nothing>
      ) : (
        <ul className="mt-4 flex flex-col gap-4">
          {largest.map((d, i) => (
            <BarRow
              key={d.id}
              href={`/data/${d.id}`}
              label={d.name}
              value={`${formatNumber(d.row_count)} (${Math.round((d.row_count / rows) * 100)}%)`}
              share={d.row_count / rows}
              color={i === 0 ? "var(--primary)" : SERIES_COLORS[i]}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function MoreLink({ href }: { href: string }) {
  return (
    <Link href={href} className="text-[12.5px] text-faint transition-colors hover:text-text">
      View all
    </Link>
  );
}

/** "+2 this week" for a list of things with a creation date; nothing when none are new. */
export function newThisWeek(items: { created_at: string }[] | undefined): KpiBadge | null {
  const since = Date.now() - 7 * 86_400_000;
  const n = items?.filter((i) => Date.parse(i.created_at) > since).length ?? 0;
  return n ? { text: `+${n} this week`, tone: "good" } : null;
}

