"use client";

import type { EChartsCoreOption } from "echarts/core";
import { Plus } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel, PanelHeader } from "@/components/app/panel";
import { SegmentedControl } from "@/components/app/segmented-control";
import { Status, StatusDot, type StatusTone } from "@/components/app/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BRAND } from "@/features/charts/brand";
import { formatNumber } from "@/features/charts/build-option";
import { KpiCard } from "@/features/home/overview-charts";
import { errorText, formatBytes } from "@/features/platform/api";
import { cn } from "@/lib/utils";

import { useEngineeringAccess, useOverview, type Days, type Overview } from "./api";
import { duration, jobDuration, KIND_LABEL, statusLabel, statusTone, when } from "./jobs";

const EChart = dynamic(() => import("@/features/charts/echart").then((m) => m.EChart), { ssr: false });

const PERIODS: { value: Days; label: string }[] = [
  { value: "1", label: "24 hours" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
];
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
/** Red in both themes. The charts turn BRAND.accent amber, which marks a value without alarming. */
const FAILED = "#e5484d";
const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;
const more = "text-[12.5px] text-faint transition-colors hover:text-text";

/** The Data Engineering group's first page. Every number comes from the workspace's own run records. */
export function OverviewScreen() {
  const [days, setDays] = useState<Days>("7");
  const access = useEngineeringAccess();
  const { data, error, isPlaceholderData } = useOverview(days, access.view);

  if (!access.loading && !access.view)
    return (
      <PageContainer>
        <PageHeader title="Data Engineering" />
        <InlineAlert tone="info">This page isn&apos;t available on this server yet.</InlineAlert>
      </PageContainer>
    );

  return (
    <PageContainer>
      <PageHeader
        title="Data Engineering"
        description="Connections, ingestion and pipelines in this workspace."
        actions={
          <>
            <SegmentedControl label="Period" value={days} onChange={setDays} options={PERIODS} />
            {access.write && (
              <>
                <Button variant="outline" nativeButton={false} render={<Link href="/connections" />}>
                  Connect a source
                </Button>
                <Button nativeButton={false} render={<Link href="/pipelines/new" />}>
                  <Plus /> New pipeline
                </Button>
              </>
            )}
          </>
        }
      />
      {error && !data && <InlineAlert>{errorText(error)}</InlineAlert>}
      {(data || !error) && (
        <div className={cn("flex flex-col gap-4 transition-opacity", isPlaceholderData && "opacity-60")} aria-busy={!data || isPlaceholderData}>
          <Numbers data={data} />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <JobsPerPeriod data={data} />
            <RunTime data={data} />
            <Failures data={data} />
            {data?.sources === null ? <LowestScores data={data} /> : <Sources data={data} />}
            <Ingestion data={data} className={data?.sources === null ? "lg:col-span-2" : undefined} />
            {data?.sources !== null && <LowestScores data={data} />}
          </div>
        </div>
      )}
    </PageContainer>
  );
}

function Numbers({ data }: { data: Overview | undefined }) {
  const loading = !data;
  const failed = data?.jobs.failed ?? 0;
  const bad = (text: string) => <span className="text-destructive-foreground">{text}</span>;
  return (
    <div className={cn("grid grid-cols-2 gap-4 md:grid-cols-3", data?.sources === null ? "xl:grid-cols-5" : "xl:grid-cols-6")}>
      {data?.sources !== null && (
        <KpiCard loading={loading} label="Connections" href="/connections" value={formatNumber(data?.sources?.total ?? 0)}
          hint={data?.sources?.failing ? bad(`${data.sources.failing} not reachable`) : data?.sources?.total ? "All reachable" : "None yet"} />
      )}
      <KpiCard loading={loading} label="Active pipelines" href="/pipelines" value={formatNumber(data?.pipelines.active ?? 0)}
        hint={`${data?.pipelines.running ?? 0} running, ${plural(data?.pipelines.drafts ?? 0, "draft")}`} />
      <KpiCard loading={loading} label="Jobs completed" href="/jobs" value={formatNumber(data?.jobs.completed ?? 0)} hint={failed ? bad(`${formatNumber(failed)} failed`) : "None failed"} />
      <KpiCard loading={loading} label="Rows processed" value={compact.format(data?.rows_read ?? 0)}
        hint={data?.bytes_read ? `${formatBytes(data.bytes_read)} read` : "Nothing read yet"} />
      <KpiCard loading={loading} label="Quality score" value={data?.quality.score ?? "–"}
        hint={data?.quality.checked ? `${plural(data.quality.checked, "dataset")} checked` : "No checks have run"} />
      <KpiCard loading={loading} label="Typical run time" value={duration(data?.run_time.median_ms)}
        hint={data?.run_time.max_ms != null ? `Slowest: ${duration(data.run_time.max_ms)}` : "No finished runs"} />
    </div>
  );
}

function label(start: string, days: number, long = false) {
  const at = new Date(start);
  if (days === 1) return at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return at.toLocaleDateString(undefined, long ? { weekday: "long", day: "numeric", month: "short" } : days === 7 ? { weekday: "short" } : { day: "numeric", month: "short" });
}

function ChartPanel({ title, legend, loading, empty, children }: {
  title: string; legend: { label: string; color: string }[]; loading: boolean; empty: string | null; children: React.ReactNode;
}) {
  return (
    <Panel className="flex min-w-0 flex-col">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="text-[14px] font-medium text-text">{title}</h2>
        <ul className="flex gap-4 text-[12.5px] text-muted">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              <span className="size-2 rounded-[2px]" style={{ background: l.color }} aria-hidden /> {l.label}
            </li>
          ))}
        </ul>
      </div>
      {loading ? <Skeleton className="mt-4 h-[210px]" /> : empty ? <p className="flex h-[226px] items-center justify-center text-center text-[13px] text-faint">{empty}</p> : children}
    </Panel>
  );
}

const AXES = {
  grid: { left: 4, right: 8, top: 16, bottom: 0, containLabel: true },
  tooltip: { trigger: "axis" },
};

function JobsPerPeriod({ data }: { data: Overview | undefined }) {
  const done = data?.jobs.completed ?? 0;
  const failed = data?.jobs.failed ?? 0;
  const option = useMemo<EChartsCoreOption>(() => {
    const series = data?.series ?? [];
    const days = data?.days ?? 7;
    const bar = { type: "bar", stack: "jobs", barMaxWidth: 34 };
    return {
      ...AXES,
      xAxis: { type: "category", data: series.map((b) => label(b.start, days)), axisLabel: { hideOverlap: true } },
      yAxis: { type: "value", minInterval: 1, splitNumber: 3 },
      series: [
        { ...bar, name: "Completed", data: series.map((b) => b.completed), itemStyle: { color: BRAND.muted } },
        { ...bar, name: "Failed", data: series.map((b) => b.failed), itemStyle: { color: FAILED } },
      ],
    };
  }, [data]);
  return (
    <ChartPanel title={data?.days === 1 ? "Jobs per hour" : "Jobs per day"} loading={!data} empty={done + failed ? null : "Nothing has finished in this period."}
      legend={[{ label: "Completed", color: "var(--muted)" }, { label: "Failed", color: FAILED }]}>
      <EChart className="mt-3" height={210} option={option} label={`Finished jobs over the period: ${done} completed, ${failed} failed.`} />
    </ChartPanel>
  );
}

function RunTime({ data }: { data: Overview | undefined }) {
  const option = useMemo<EChartsCoreOption>(() => {
    const series = data?.series ?? [];
    const days = data?.days ?? 7;
    // Periods without a run are left empty, never drawn as zero; the dots keep a lone day visible.
    const line = { type: "line", connectNulls: true, symbol: "circle", symbolSize: 5, lineStyle: { width: 2 } };
    return {
      ...AXES,
      tooltip: { trigger: "axis", valueFormatter: (v: unknown) => (typeof v === "number" ? duration(v) : "No runs") },
      xAxis: { type: "category", data: series.map((b) => label(b.start, days)), axisLabel: { hideOverlap: true } },
      yAxis: { type: "value", splitNumber: 3, axisLabel: { formatter: (v: number) => (v ? duration(v) : "0") } },
      series: [
        { ...line, name: "Slowest", data: series.map((b) => b.max_ms), color: BRAND.faint },
        { ...line, name: "Typical", data: series.map((b) => b.median_ms), color: BRAND.primary },
      ],
    };
  }, [data]);
  const { median_ms: median, max_ms: max } = data?.run_time ?? { median_ms: null, max_ms: null };
  return (
    <ChartPanel title="Pipeline run time" loading={!data} empty={median == null ? "No pipeline has finished in this period." : null}
      legend={[{ label: "Typical", color: "var(--primary)" }, { label: "Slowest", color: "var(--faint)" }]}>
      <EChart className="mt-3" height={210} option={option} label={`Pipeline run time: typically ${duration(median)}, slowest ${duration(max)}.`} />
    </ChartPanel>
  );
}

/** A titled list with its own loading and empty states. */
function List({ title, link, loading, empty, children, className }: {
  title: string; link: { href: string; label: string }; loading: boolean; empty: string | null; children: React.ReactNode; className?: string;
}) {
  return (
    <Panel variant="flush" className={cn("min-w-0", className)}>
      <PanelHeader title={title} actions={<Link href={link.href} className={more}>{link.label}</Link>} />
      {loading ? (
        <div className="flex flex-col gap-4 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-4" />)}</div>
      ) : empty ? (
        <p className="flex min-h-28 flex-1 items-center justify-center px-5 py-6 text-center text-[13px] text-faint">{empty}</p>
      ) : (
        children
      )}
    </Panel>
  );
}

const row = "flex items-center justify-between gap-4 px-5 py-3 transition-colors duration-100 hover:bg-surface-2";

function Failures({ data }: { data: Overview | undefined }) {
  return (
    <List title="Recent failures" link={{ href: `/jobs?status=failed&days=${data?.days ?? 7}`, label: "All failures" }} loading={!data} empty={data?.failures.length ? null : "Nothing failed in this period."}>
      <ul className="divide-y divide-line">
        {data?.failures.map((j) => (
          <li key={`${j.kind}-${j.id}`}>
            <Link href={`/jobs?job=${j.kind}:${j.id}`} className={row}>
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-[13px] text-text">
                  <StatusDot tone="failed" />
                  <span className="truncate">{j.name}</span>
                  <span className="shrink-0 text-faint">{KIND_LABEL[j.kind]}</span>
                </span>
                <span className="mt-0.5 line-clamp-2 break-words text-[12.5px] text-muted">{j.error ?? "No reason was recorded."}</span>
              </span>
              <time dateTime={j.created_at} className="shrink-0 text-[12.5px] text-faint">{when(j.created_at)}</time>
            </Link>
          </li>
        ))}
      </ul>
    </List>
  );
}

const HEALTH: Record<"ok" | "failing" | "stale" | "off", { tone: StatusTone; text: (checked: string | null) => string }> = {
  ok: { tone: "success", text: (at) => `Checked ${when(at).toLowerCase()}` },
  failing: { tone: "failed", text: (at) => `Not reachable, checked ${when(at).toLowerCase()}` },
  stale: { tone: "stale", text: (at) => (at ? `Last checked ${when(at).toLowerCase()}` : "Not checked yet") },
  off: { tone: "paused", text: () => "Turned off" },
};

function Sources({ data }: { data: Overview | undefined }) {
  const items = data?.sources?.items ?? [];
  return (
    <List title="Source health" link={{ href: "/connections", label: "Connections" }} loading={!data} empty={items.length ? null : "No databases are connected."}>
      <ul className="divide-y divide-line">
        {items.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-4 px-5 py-3 text-[13px]" title={s.error ?? undefined}>
            <span className="flex min-w-0 items-center gap-2 text-text">
              <StatusDot tone={HEALTH[s.health].tone} title={HEALTH[s.health].text(s.checked_at)} />
              <span className="truncate">{s.name}</span>
            </span>
            <span className="shrink-0 text-[12.5px] text-faint">{HEALTH[s.health].text(s.checked_at)}</span>
          </li>
        ))}
      </ul>
    </List>
  );
}

function Ingestion({ data, className }: { data: Overview | undefined; className?: string }) {
  const count = (n: number | null) => (n == null ? "–" : formatNumber(n));
  return (
    <List title="Recent ingestion" link={{ href: "/jobs?kind=sync", label: "All syncs" }} loading={!data} empty={data?.ingestion.length ? null : "No data has been synced from a database yet."} className={className}>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[12px] text-faint [&>th]:h-9 [&>th]:px-3 [&>th]:font-medium [&>th:first-child]:pl-5 [&>th:last-child]:pr-5">
              <th scope="col">Dataset</th>
              <th scope="col">Status</th>
              <th scope="col" className="text-right">Read</th>
              <th scope="col" className="text-right max-sm:hidden">Written</th>
              <th scope="col" className="text-right max-sm:hidden" title="Rows with a value that didn't fit its column; the cell was left empty">With errors</th>
              <th scope="col" className="text-right">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data?.ingestion.map((j) => (
              <tr key={j.id} className="[&>td]:h-10 [&>td]:px-3 [&>td:first-child]:pl-5 [&>td:last-child]:pr-5">
                <td className="max-w-[220px] truncate">
                  <Link href={`/jobs?job=sync:${j.id}`} className="text-text hover:underline">{j.name}</Link>
                </td>
                <td><Status tone={statusTone(j.status)} label={statusLabel(j.status)} /></td>
                <td className="text-right tabular-nums text-text">{count(j.rows_read)}</td>
                <td className="text-right tabular-nums text-text max-sm:hidden">{j.status === "completed" ? count(j.rows_written) : "–"}</td>
                <td className={cn("text-right tabular-nums max-sm:hidden", j.rows_rejected ? "text-warning-foreground" : "text-text")}>{count(j.rows_rejected)}</td>
                <td className="whitespace-nowrap text-right tabular-nums text-text">{jobDuration(j)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </List>
  );
}

function LowestScores({ data }: { data: Overview | undefined }) {
  const q = data?.quality;
  return (
    <List title="Lowest quality scores" link={{ href: "/data", label: "Datasets" }} loading={!data} empty={q?.lowest.length || q?.unchecked ? null : "No datasets yet."}>
      <ul className="divide-y divide-line">
        {q?.lowest.map((d) => (
          <li key={d.dataset_id}>
            <Link href={`/data/${d.dataset_id}?tab=quality`} className={cn(row, "text-[13px]")}>
              <span className="truncate text-text">{d.name}</span>
              <span className="flex shrink-0 items-center gap-3">
                <span className="h-1 w-20 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full bg-text" style={{ width: `${d.score}%` }} />
                </span>
                <span className={cn("w-8 text-right tabular-nums", d.score < 70 ? "text-destructive-foreground" : "text-text")}>{d.score}</span>
              </span>
            </Link>
          </li>
        ))}
        {!!q?.unchecked && (
          <li className="px-5 py-3 text-[12.5px] text-faint">
            {plural(q.unchecked, "dataset")} {q.unchecked === 1 ? "has" : "have"} no checks yet. Add them on a dataset&apos;s Quality tab.
          </li>
        )}
      </ul>
    </List>
  );
}
