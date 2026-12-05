"use client";

import { format, formatDistanceToNowStrict, parseISO } from "date-fns";
import { Check, ChevronRight, FileSpreadsheet, LayoutDashboard, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import { Panel, PanelHeader } from "@/components/app/panel";
import { StatStrip } from "@/components/app/stat-strip";
import { Status, toneOf, type StatusTone } from "@/components/app/status";
import { Skeleton } from "@/components/ui/skeleton";
import { useAlerts, useUnreadCount } from "@/features/alerts/api";
import { useMe } from "@/features/auth/hooks";
import { formatNumber } from "@/features/charts/build-option";
import { useDashboards } from "@/features/dashboards/hooks";
import { useDatasets, type Dataset } from "@/features/datasets/api";
import { freshnessOf } from "@/features/datasets/freshness";
import { formatBytes, useDynamicTables, usePipelines, type DynamicTable, type Pipeline } from "@/features/platform/api";
import { useActivity, useMembers, type Activity } from "@/features/profile/api";
import { useTasks } from "@/features/team/api";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ helpers */

const noop = () => () => {};

/** Today's date in the viewer's own time zone (rendered on the client so the server's zone can't leak in). */
export function TodayLabel() {
  const label = useSyncExternalStore(noop, () => format(new Date(), "EEEE, d MMMM"), () => "");
  return label ? <span>{label}</span> : null;
}

function since(at: string | null | undefined) {
  if (!at) return "never";
  try {
    return formatDistanceToNowStrict(parseISO(at), { addSuffix: true });
  } catch {
    return "–";
  }
}

/** A dynamic table is behind when it failed, or has gone two intervals without a refresh. */
function behind(t: DynamicTable, now = Date.now()) {
  if (t.paused) return false;
  if (t.status === "failed") return true;
  if (!t.interval_minutes || !t.last_refresh_at) return false;
  return now - Date.parse(t.last_refresh_at) > 2 * t.interval_minutes * 60_000;
}

/* ------------------------------------------------------------------ setup */

/**
 * First-run checklist: add data → build a dashboard → invite a teammate. One compact row with the
 * three steps inline; hidden once all are done.
 */
export function GettingStarted() {
  const { data: datasets } = useDatasets();
  const { data: dashboards } = useDashboards();
  const { data: members } = useMembers();
  const { data: me } = useMe();
  if (!datasets || !dashboards || !members) return null;

  const steps = [
    { done: datasets.length > 0, title: "Add data", hint: "Upload a file or connect a database", href: "/data", icon: FileSpreadsheet },
    { done: dashboards.length > 0, title: "Build a dashboard", hint: "Charts from your data", href: "/dashboards", icon: LayoutDashboard },
    { done: members.length > 1, title: "Invite your team", hint: "Share and assign data tasks", href: "/team", icon: Users, ownerOnly: true },
  ].filter((s) => !s.ownerOnly || me?.role === "owner");
  const doneCount = steps.filter((s) => s.done).length;
  if (doneCount === steps.length) return null;

  return (
    <section aria-label="Set up your workspace" className="flex flex-wrap items-stretch overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex min-w-[160px] flex-col justify-center gap-1 border-line px-4 py-2.5 max-md:w-full max-md:border-b md:border-r">
        <span className="text-[13px] font-semibold text-text">Set up</span>
        <span className="text-[12px] text-faint">
          {doneCount} of {steps.length} done
        </span>
      </div>
      <ol className="flex flex-1 flex-wrap divide-line md:divide-x">
        {steps.map((s, i) => (
          <li key={s.title} className="min-w-[200px] flex-1">
            <Link href={s.href} className="group flex h-full items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2">
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                  s.done ? "bg-success text-white" : "border border-line-strong text-faint",
                )}
                aria-hidden
              >
                {s.done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className={cn("text-[13px] font-medium", s.done ? "text-faint line-through" : "text-text")}>{s.title}</span>
                <span className="truncate text-[12px] text-faint">{s.done ? "Done" : s.hint}</span>
              </span>
              {!s.done && <ChevronRight className="ml-auto size-3.5 shrink-0 text-faint group-hover:text-text" aria-hidden />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ attention */

type Issue = { key: string; kind: string; name: string; problem: string; tone: StatusTone; at: string | null; href: string };

/** Everything that is broken, late or waiting on the viewer, worst first. Derived from live workspace state. */
function useIssues() {
  const datasets = useDatasets();
  const pipelines = usePipelines();
  const dynamic = useDynamicTables();
  const alerts = useAlerts();
  const tasks = useTasks();
  const { data: me } = useMe();

  const issues = useMemo(() => {
    const now = Date.now();
    const out: Issue[] = [];
    for (const p of pipelines.data ?? []) {
      if (p.last_status === "failed")
        out.push({ key: `p${p.id}`, kind: "Pipeline", name: p.name, problem: "Last run failed", tone: "failed", at: p.last_run_at, href: `/pipelines/${p.id}` });
      else if (p.problems.length)
        out.push({ key: `pv${p.id}`, kind: "Pipeline", name: p.name, problem: p.problems[0], tone: "warning", at: p.updated_at, href: `/pipelines/${p.id}` });
    }
    for (const d of datasets.data ?? []) {
      const f = freshnessOf(d, now);
      if (f.tone === "failed")
        out.push({ key: `d${d.id}`, kind: "Dataset", name: d.name, problem: d.sync_error ?? "Sync failed", tone: "failed", at: d.sync_finished_at ?? d.last_synced_at ?? null, href: `/data/${d.id}` });
      else if (f.tone === "stale")
        out.push({ key: `d${d.id}`, kind: "Dataset", name: d.name, problem: `No ${d.refresh} sync since ${since(d.last_synced_at)}`, tone: "stale", at: d.last_synced_at ?? null, href: `/data/${d.id}` });
    }
    for (const t of dynamic.data ?? []) {
      if (behind(t, now))
        out.push({
          key: `t${t.id}`,
          kind: "Dynamic table",
          name: t.name,
          problem: t.status === "failed" ? (t.last_error ?? "Refresh failed") : "Behind its refresh schedule",
          tone: t.status === "failed" ? "failed" : "stale",
          at: t.last_refresh_at,
          href: `/dynamic-tables/${t.id}`,
        });
    }
    for (const a of alerts.data ?? []) {
      if (a.enabled && a.state !== "ok")
        out.push({
          key: `a${a.id}`,
          kind: "Alert",
          name: a.name,
          problem: a.state === "error" ? "Could not be checked" : "Triggered on its last check",
          tone: a.state === "error" ? "failed" : "warning",
          at: null,
          href: "/alerts",
        });
    }
    const today = format(new Date(), "yyyy-MM-dd");
    for (const t of tasks.data ?? []) {
      if (t.assignee_id === me?.id && t.status !== "done" && t.due_date && t.due_date <= today)
        out.push({ key: `k${t.id}`, kind: "Task", name: t.title, problem: t.due_date < today ? `Overdue since ${t.due_date}` : "Due today", tone: t.due_date < today ? "failed" : "warning", at: null, href: "/team" });
    }
    const rank: Record<StatusTone, number> = { failed: 0, stale: 1, warning: 2, running: 3, queued: 4, paused: 5, idle: 6, success: 7 };
    return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
  }, [datasets.data, pipelines.data, dynamic.data, alerts.data, tasks.data, me?.id]);

  return { issues, loading: datasets.isPending || pipelines.isPending || dynamic.isPending };
}

const ISSUE_COLUMNS: Column<Issue>[] = [
  { id: "status", header: "Status", width: "w-28", cell: (i) => <Status tone={i.tone} /> },
  { id: "name", header: "Object", cell: (i) => <span className="font-medium">{i.name}</span>, sortValue: (i) => i.name },
  { id: "kind", header: "Type", width: "w-32", hideBelow: "md", cell: (i) => <span className="text-muted">{i.kind}</span>, sortValue: (i) => i.kind },
  { id: "problem", header: "Problem", hideBelow: "sm", cell: (i) => <span className="block max-w-[420px] truncate text-muted">{i.problem}</span> },
  { id: "at", header: "Since", width: "w-36", align: "right", hideBelow: "lg", cell: (i) => <span className="text-faint">{i.at ? since(i.at) : "–"}</span>, sortValue: (i) => (i.at ? -Date.parse(i.at) : null) },
];

/* ------------------------------------------------------------------ overview */

/** Workspace health in numbers. */
function HealthStrip({ issues }: { issues: Issue[] }) {
  const datasets = useDatasets();
  const pipelines = usePipelines();
  const dynamic = useDynamicTables();
  const rows = (datasets.data ?? []).reduce((n, d) => n + d.row_count, 0);
  const bytes = (datasets.data ?? []).reduce((n, d) => n + d.file_size, 0);
  const failing = issues.filter((i) => i.kind === "Pipeline" && i.tone === "failed").length;
  const stale = issues.filter((i) => i.kind === "Dataset").length;
  const tablesBehind = issues.filter((i) => i.kind === "Dynamic table").length;
  const scheduled = (pipelines.data ?? []).filter((p) => p.enabled && p.schedule !== "manual").length;

  return (
    <StatStrip
      loading={datasets.isPending}
      stats={[
        { label: "Datasets", value: formatNumber(datasets.data?.length ?? 0), hint: formatBytes(bytes), href: "/data" },
        { label: "Rows managed", value: formatNumber(rows), hint: "Across all datasets" },
        {
          label: "Failing pipelines",
          value: pipelines.isError ? "–" : failing,
          hint: pipelines.data ? `${pipelines.data.length} total · ${scheduled} scheduled` : undefined,
          tone: failing ? "bad" : "default",
          href: "/pipelines",
        },
        { label: "Stale or failed sources", value: stale, hint: "Synced datasets past their schedule", tone: stale ? "warn" : "default", href: "/data" },
        {
          label: "Dynamic tables behind",
          value: dynamic.isError ? "–" : tablesBehind,
          hint: dynamic.data ? `${dynamic.data.length} total` : undefined,
          tone: tablesBehind ? "warn" : "default",
          href: "/dynamic-tables",
        },
      ]}
    />
  );
}

const DATASET_COLUMNS: Column<Dataset>[] = [
  { id: "name", header: "Name", cell: (d) => <span className="block max-w-[280px] truncate font-medium">{d.name}</span>, sortValue: (d) => d.name },
  { id: "fresh", header: "Freshness", width: "w-28", hideBelow: "sm", cell: (d) => { const f = freshnessOf(d); return <Status tone={f.tone} label={f.label} />; } },
  { id: "rows", header: "Rows", align: "right", mono: true, width: "w-24", cell: (d) => formatNumber(d.row_count), sortValue: (d) => d.row_count },
  { id: "updated", header: "Updated", align: "right", width: "w-32", hideBelow: "md", cell: (d) => <span className="text-faint">{since(d.updated_at ?? d.created_at)}</span>, sortValue: (d) => -Date.parse(d.updated_at ?? d.created_at) },
];

const PIPELINE_COLUMNS: Column<Pipeline>[] = [
  { id: "name", header: "Pipeline", cell: (p) => <span className="block max-w-[260px] truncate font-medium">{p.name}</span>, sortValue: (p) => p.name },
  { id: "status", header: "Last run", width: "w-28", cell: (p) => <Status tone={p.last_status ? toneOf(p.last_status) : "idle"} /> },
  { id: "schedule", header: "Schedule", width: "w-24", hideBelow: "md", cell: (p) => <span className="capitalize text-muted">{p.enabled ? p.schedule : "Paused"}</span> },
  { id: "at", header: "Ran", align: "right", width: "w-32", hideBelow: "sm", cell: (p) => <span className="text-faint">{since(p.last_run_at)}</span>, sortValue: (p) => (p.last_run_at ? -Date.parse(p.last_run_at) : null) },
];

function ActivityFeed() {
  const { data, isPending, isError } = useActivity();
  return (
    <Panel variant="flush" className="min-h-0">
      <PanelHeader title="Activity" description="Across the workspace" />
      {isPending ? (
        <div className="flex flex-col gap-3 p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-8" />
          ))}
        </div>
      ) : isError || !data?.length ? (
        <p className="px-4 py-8 text-center text-[13px] text-faint">{isError ? "Activity couldn't be loaded." : "No activity yet."}</p>
      ) : (
        <ol className="flex max-h-[560px] flex-col overflow-y-auto">
          {data.slice(0, 20).map((a: Activity) => (
            <li key={a.id} className="flex gap-3 border-b border-line px-4 py-2.5 last:border-0">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-line-strong" aria-hidden />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="text-[13px] leading-snug text-text">
                  <span className="font-medium">{a.actor}</span> <span className="text-muted">{a.title}</span>
                </p>
                {a.detail && <p className="truncate text-[12px] text-faint">{a.detail}</p>}
              </div>
              <time dateTime={a.at} className="shrink-0 text-[11.5px] tabular-nums text-faint">
                {since(a.at).replace(" ago", "")}
              </time>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

function SectionHead({ title, count, href, linkLabel }: { title: string; count?: number; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="flex items-baseline gap-2 text-[13px] font-semibold text-text">
        {title}
        {count != null && <span className="font-mono text-[12px] font-normal tabular-nums text-faint">{count}</span>}
      </h2>
      {href && (
        <Link href={href} className="text-[12.5px] text-faint transition-colors hover:text-text">
          {linkLabel ?? "View all"}
        </Link>
      )}
    </div>
  );
}

/** The operational home: health numbers, what needs attention, recent data and runs, and team activity. */
export function Overview() {
  const { issues, loading } = useIssues();
  const datasets = useDatasets();
  const pipelines = usePipelines();

  const recentDatasets = useMemo(
    () => [...(datasets.data ?? [])].sort((a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)).slice(0, 8),
    [datasets.data],
  );
  const recentRuns = useMemo(
    () => [...(pipelines.data ?? [])].filter((p) => p.last_run_at).sort((a, b) => b.last_run_at!.localeCompare(a.last_run_at!)).slice(0, 6),
    [pipelines.data],
  );

  return (
    <>
      <HealthStrip issues={issues} />
      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="flex flex-col gap-2" aria-label="Needs attention">
            <SectionHead title="Needs attention" count={loading ? undefined : issues.length} />
            <DataTable
              caption="Needs attention"
              columns={ISSUE_COLUMNS}
              rows={loading ? undefined : issues}
              loading={loading}
              rowKey={(i) => i.key}
              href={(i) => i.href}
              empty="Nothing is failing or late. Pipelines, syncs, dynamic tables and alerts are all healthy."
              maxHeight="360px"
            />
          </section>
          <div className="grid min-w-0 gap-5 2xl:grid-cols-2">
            <section className="flex min-w-0 flex-col gap-2" aria-label="Recent datasets">
              <SectionHead title="Recent datasets" href="/data" />
              <DataTable
                caption="Recent datasets"
                columns={DATASET_COLUMNS}
                rows={datasets.data && recentDatasets}
                loading={datasets.isPending}
                error={datasets.isError ? datasets.error.message : undefined}
                rowKey={(d) => d.id}
                href={(d) => `/data/${d.id}`}
                empty={
                  <>
                    No datasets yet.{" "}
                    <Link href="/data" className="text-highlight hover:underline">
                      Add data
                    </Link>
                  </>
                }
              />
            </section>
            <section className="flex min-w-0 flex-col gap-2" aria-label="Recent pipeline runs">
              <SectionHead title="Recent pipeline runs" href="/pipelines" />
              <DataTable
                caption="Recent pipeline runs"
                columns={PIPELINE_COLUMNS}
                rows={pipelines.data && recentRuns}
                loading={pipelines.isPending}
                error={pipelines.isError ? pipelines.error.message : undefined}
                rowKey={(p) => p.id}
                href={(p) => `/pipelines/${p.id}`}
                empty={
                  <>
                    No pipeline has run yet.{" "}
                    <Link href="/pipelines" className="text-highlight hover:underline">
                      Build a pipeline
                    </Link>
                  </>
                }
              />
            </section>
          </div>
        </div>
        <ActivityFeed />
      </div>
    </>
  );
}

/** Unread notifications, for the header line. */
export function UnreadLink() {
  const { data } = useUnreadCount();
  const n = data?.count ?? 0;
  if (!n) return null;
  return (
    <Link href="/alerts" className="text-[12.5px] text-faint transition-colors hover:text-text">
      {n} unread notification{n === 1 ? "" : "s"}
    </Link>
  );
}
