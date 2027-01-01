"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useState, useSyncExternalStore } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import { Facet, FilterBar } from "@/components/app/filter-bar";
import { InlineAlert } from "@/components/app/inline-alert";
import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import { Status, StatusDot } from "@/components/app/status";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { formatNumber } from "@/features/charts/build-option";
import { errorText } from "@/features/platform/api";

import { useEngineeringAccess, useJob, useJobAction, useJobs, type JobFilters } from "./api";
import { jobDuration, duration, jobHref, KIND_LABEL, KINDS, runAgain, startedBy, starts, statusLabel, STATUSES, statusTone, when, type Job, type JobDetail, type JobKind, type JobStatus } from "./jobs";

const PERIODS = [
  { value: "1", label: "Last 24 hours" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
];
const count = (n: number | null) => (n == null ? "–" : formatNumber(n));
const one = <T extends string>(value: string | null, of: readonly T[]) => (of.includes(value as T) ? (value as T) : null);

const COLUMNS: Column<Job>[] = [
  { id: "name", header: "Job", width: "w-full max-w-0", cell: (j) => <span className="block truncate" title={j.name}>{j.name}</span> },
  { id: "kind", header: "Type", cell: (j) => <span className="text-muted">{KIND_LABEL[j.kind]}</span>, hideBelow: "sm" },
  { id: "status", header: "Status", cell: (j) => <Status tone={statusTone(j.status)} label={statusLabel(j.status)} /> },
  { id: "by", header: "Started by", cell: (j) => <span className="text-muted">{startedBy(j)}</span>, hideBelow: "lg" },
  {
    id: "at", header: "Started", hideBelow: "sm",
    cell: (j) => <time dateTime={j.starts_at ?? j.created_at} title={new Date(j.starts_at ?? j.created_at).toLocaleString()} className="text-muted">{j.starts_at ? starts(j.starts_at) : when(j.created_at)}</time>,
  },
  { id: "time", header: "Time", align: "right", cell: (j) => <span className="tabular-nums">{jobDuration(j)}</span> },
  { id: "rows", header: "Rows written", align: "right", cell: (j) => <span className="tabular-nums">{count(j.rows_written)}</span>, hideBelow: "md" },
];

const WIDE = "(min-width: 1280px)";
/** Whether there is room for the details beside the list. Otherwise they slide in over it. */
function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    () => window.matchMedia(WIDE).matches,
    () => true,
  );
}

/** Every sync, pipeline run, table refresh and quality check. The filters and the open job live in the address, so a link keeps them. */
export function JobsScreen() {
  const params = useSearchParams();
  const access = useEngineeringAccess();
  const wide = useWide();
  const [kind, setKind] = useState<JobKind | null>(one(params.get("kind"), KINDS));
  const [status, setStatus] = useState<JobStatus | null>(one(params.get("status"), STATUSES));
  const [days, setDays] = useState(one(params.get("days"), PERIODS.map((p) => p.value)) ?? "7");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(params.get("job"));
  const filters: JobFilters = { kind, status, days, search: useDeferredValue(search.trim()) };
  const jobs = useJobs(filters, access.view);
  const rows = jobs.data?.pages.flatMap((p) => p.jobs);

  useEffect(() => {
    const p = new URLSearchParams();
    if (kind) p.set("kind", kind);
    if (status) p.set("status", status);
    if (days !== "7") p.set("days", days);
    if (open) p.set("job", open);
    window.history.replaceState(null, "", p.size ? `/jobs?${p}` : "/jobs");
  }, [kind, status, days, open]);

  if (!access.loading && !access.view)
    return (
      <PageContainer>
        <PageHeader title="Jobs" />
        <InlineAlert tone="info">This page isn&apos;t available on this server yet.</InlineAlert>
      </PageContainer>
    );

  const filtered = !!(kind || status || search || days !== "7");
  const clear = () => (setKind(null), setStatus(null), setDays("7"), setSearch(""));
  const details = open && <Details key={open} job={open} canRun={access.write} onClose={() => setOpen(null)} onStarted={() => setOpen(null)} />;
  return (
    <PageContainer>
      <PageHeader title="Jobs" description="Every sync, pipeline run, table refresh and quality check, newest first." />
      <FilterBar search={search} onSearch={setSearch} placeholder="Search by name" onClear={filtered ? clear : undefined}>
        <Facet label="Type" value={kind} onChange={setKind} options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        <Facet label="Status" value={status} onChange={setStatus} options={STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))} />
        <Facet label="Period" value={days} onChange={(d) => setDays(d ?? "7")} options={PERIODS} />
      </FilterBar>
      <div className={details && wide ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]" : undefined}>
        <div className="flex min-w-0 flex-col gap-3">
          <DataTable
            caption="Jobs"
            columns={COLUMNS}
            rows={rows}
            rowKey={(j) => `${j.kind}:${j.id}`}
            onRowClick={(j) => setOpen(`${j.kind}:${j.id}`)}
            loading={access.loading || jobs.isPending}
            error={jobs.error && !rows ? errorText(jobs.error) : undefined}
            empty={filtered ? "No jobs match these filters." : "Nothing has run in the last 7 days."}
          />
          {jobs.hasNextPage && (
            <Button variant="outline" className="self-center" onClick={() => jobs.fetchNextPage()} disabled={jobs.isFetchingNextPage}>
              {jobs.isFetchingNextPage ? "Loading…" : "Show older jobs"}
            </Button>
          )}
        </div>
        {details && wide && <Panel className="sticky top-[76px] max-h-[calc(100dvh-96px)] overflow-y-auto">{details}</Panel>}
      </div>
      {!wide && (
        <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
          <SheetContent side="bottom" showCloseButton={false} className="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-5">
            <SheetTitle className="sr-only">Job details</SheetTitle>
            {details}
          </SheetContent>
        </Sheet>
      )}
    </PageContainer>
  );
}

const stopPath = (j: Job) =>
  j.status === "running" || j.status === "queued" || j.status === "waiting"
    ? j.kind === "pipeline" ? `/pipelines/${j.target_id}/runs/${j.id}/cancel` : j.kind === "sync" ? `/datasets/${j.target_id}/syncs/${j.id}/cancel` : null
    : null;

function Details({ job, canRun, onClose, onStarted }: { job: string; canRun: boolean; onClose: () => void; onStarted: () => void }) {
  const [kind, id] = job.split(":");
  const { data: j, error } = useJob(kind, id);
  const action = useJobAction();
  const again = j && canRun ? runAgain(j, j.steps) : null;
  const stop = j && canRun ? stopPath(j) : null;
  return (
    <section aria-label="Job details" className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 break-words text-[14px] font-medium text-text">{j?.name ?? "Job"}</h2>
        <span className="flex shrink-0 items-center gap-2">
          {j && <Status tone={statusTone(j.status)} label={statusLabel(j.status)} />}
          <button type="button" onClick={onClose} aria-label="Close details" className="flex size-7 items-center justify-center rounded-md text-faint transition-colors hover:bg-surface-2 hover:text-text">
            <X className="size-4" aria-hidden />
          </button>
        </span>
      </div>
      {error ? <InlineAlert>{errorText(error)}</InlineAlert> : !j ? <Skeleton className="h-40" /> : <Facts j={j} />}
      {j && (
        <div className="flex flex-wrap gap-2">
          {again && <Button onClick={() => action.mutate(again, { onSuccess: onStarted })} disabled={action.isPending}>{action.isPending ? "Starting…" : again.label}</Button>}
          {stop && <Button variant="outline" onClick={() => action.mutate({ path: stop })} disabled={action.isPending || action.isSuccess}>{action.isSuccess ? "Stopping…" : "Stop"}</Button>}
          <Button variant="outline" nativeButton={false} render={<Link href={jobHref(j)} />}>
            {j.kind === "pipeline" ? "Open pipeline" : j.kind === "refresh" ? "Open table" : "Open dataset"}
          </Button>
        </div>
      )}
      {action.error && <InlineAlert>{errorText(action.error)}</InlineAlert>}
    </section>
  );
}

function Facts({ j }: { j: JobDetail }) {
  const facts: [string, React.ReactNode][] = [
    ["Type", KIND_LABEL[j.kind]],
    ["Started by", startedBy(j)],
    [j.starts_at ? "Starts" : "Started", new Date(j.starts_at ?? j.started_at ?? j.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })],
    ["Time", jobDuration(j)],
    ...(j.rows_read != null ? [[j.kind === "quality" ? "Rows checked" : "Rows read", count(j.rows_read)] as [string, string]] : []),
    ...(j.rows_written != null ? [["Rows written", count(j.rows_written)] as [string, string]] : []),
    ...(j.rows_rejected ? [[j.kind === "sync" ? "Rows with errors" : "Rows rejected", count(j.rows_rejected)] as [string, string]] : []),
    ...(j.attempt > 1 ? [["Attempt", String(j.attempt)] as [string, string]] : []),
  ];
  const log = j.steps.flatMap((s) => s.logs.map((line) => (j.steps.length > 1 ? `${s.name}: ${line}` : line)));
  return (
    <>
      {j.error && <InlineAlert><span className="break-words">{j.error}</span></InlineAlert>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[13px]">
        {facts.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-faint">{name}</dt>
            <dd className="text-text">{value}</dd>
          </div>
        ))}
      </dl>
      {j.steps.length > 0 && (
        <ul aria-label={j.kind === "quality" ? "Checks" : "Steps"} className="divide-y divide-line border-y border-line">
          {j.steps.map((s) => (
            <li key={s.id} className="flex flex-col gap-0.5 py-2 text-[13px]">
              <span className="flex items-baseline justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-text">
                  <StatusDot tone={statusTone(s.status)} title={statusLabel(s.status)} />
                  <span className="break-words">{s.name}</span>
                </span>
                <span className="shrink-0 tabular-nums text-faint">
                  {s.duration_ms == null && s.rows == null
                    ? statusLabel(s.status)
                    : [s.rows != null && `${count(s.rows)} ${j.kind === "quality" ? "failed" : "rows"}`, s.duration_ms != null && duration(s.duration_ms)].filter(Boolean).join(" · ")}
                </span>
              </span>
              {s.error && s.error !== j.error && <span className="break-words pl-3.5 text-[12.5px] text-muted">{s.error}</span>}
            </li>
          ))}
        </ul>
      )}
      {j.notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-[12.5px] text-muted">
          {j.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      )}
      {log.length > 0 && (
        <pre tabIndex={0} aria-label="Log" className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-3 font-mono text-[11.5px] leading-relaxed text-muted">
          {log.join("\n")}
        </pre>
      )}
    </>
  );
}
