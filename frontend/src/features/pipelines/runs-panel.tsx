"use client";

import { GitCompare, Loader2, Play, RotateCcw, Square, Wand2, CalendarRange, Activity } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  formatBytes, formatMs, isWaitingRetry, useAiStatus, useBackfill, useCompare, useInsights, usePipelineAction, usePipelineRuns,
  type Debug, type PGraph, type PNode, type Pipeline, type PipelineRun, type StartRun, type StepRun,
} from "@/features/platform/api";
import { Chip, ErrorLine, SectionTitle, ago } from "@/features/platform/ui";
import { cn } from "@/lib/utils";

import { scheduleText } from "./schedule";

const MODE_LABEL: Record<PipelineRun["mode"], string> = { all: "Whole pipeline", node: "One step", from: "From a step", retry: "Retry", backfill: "Backfill window" };
const CATEGORY_LABEL: Record<string, string> = {
  definition: "Step definition", data: "Data", resource: "Size or memory limit", dependency: "Database, file or network", timeout: "Time limit", cancelled: "Cancelled", internal: "Our side",
};

type Props = {
  pipeline: Pipeline;
  nodes: PNode[];
  /** The step selected on the canvas, for "run this step". */
  selected: string | null;
  onApplyFix: (g: PGraph, actionId: string) => void;
  /** Show this run's step statuses on the canvas. */
  onShowRun: (run: PipelineRun | null) => void;
};

export function RunsPanel({ pipeline, nodes, selected, onApplyFix, onShowRun }: Props) {
  const runs = usePipelineRuns(pipeline.id);
  const actions = usePipelineAction(pipeline.id);
  const ai = useAiStatus();
  const [openId, setOpenId] = useState<string | null>(null);
  const [compareTo, setCompareTo] = useState<string | null>(null);
  const [debug, setDebug] = useState<Debug | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [useDraft, setUseDraft] = useState(false);
  const [backfillOpen, setBackfillOpen] = useState(false);
  const open = runs.data?.find((r) => r.id === openId) ?? runs.data?.[0];
  const active = runs.data?.find((r) => (r.status === "queued" || r.status === "running") && !isWaitingRetry(r));
  const label = (id: string) => nodes.find((n) => n.id === id)?.data.label ?? id;
  const blocked = pipeline.needs_approval || (useDraft ? pipeline.problems.length > 0 : false);
  const start = (body: StartRun = {}) =>
    actions.run.mutate({ ...body, confirm_overwrite: confirmOverwrite, use_draft: useDraft }, {
      onSuccess: (r) => { setOpenId(r.id); onShowRun(r); },
    });
  const selLabel = selected ? label(selected) : null;

  return (
    <section className="flex flex-col gap-4" aria-label="Runs">
      <SectionTitle>Runs</SectionTitle>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => start()} disabled={actions.run.isPending || !!active || blocked}>
          {active ? <Loader2 className="animate-spin" /> : <Play />} Run pipeline
        </Button>
        <Button size="sm" variant="outline" onClick={() => selected && start({ mode: "node", node_id: selected })} disabled={!selected || !!active || blocked}
          title={selLabel ? `Run only “${selLabel}”, reusing unchanged inputs` : "Select a step on the canvas"}>
          Run selected step
        </Button>
        <Button size="sm" variant="outline" onClick={() => selected && start({ mode: "from", node_id: selected })} disabled={!selected || !!active || blocked}
          title={selLabel ? `Run “${selLabel}” and everything after it` : "Select a step on the canvas"}>
          Run from selected
        </Button>
        <Button size="sm" variant="outline" onClick={() => setBackfillOpen(true)} disabled={!!active || blocked}><CalendarRange /> Backfill</Button>
        {active && (
          <Button size="sm" variant="destructive" onClick={() => actions.cancel.mutate(active.id)} disabled={actions.cancel.isPending || active.cancel_requested}>
            <Square /> {active.cancel_requested ? "Stopping…" : "Cancel run"}
          </Button>
        )}
        <label className="ml-auto flex items-center gap-2 text-[12px] text-muted" title="Runs use the published version. Tick to try the unpublished draft once.">
          <input type="checkbox" checked={useDraft} onChange={(e) => setUseDraft(e.target.checked)} className="size-4 accent-[var(--primary)]" disabled={!pipeline.has_unpublished_changes} />
          Run the draft
        </label>
        <label className="flex items-center gap-2 text-[12px] text-muted">
          <input type="checkbox" checked={confirmOverwrite} onChange={(e) => setConfirmOverwrite(e.target.checked)} className="size-4 accent-[var(--primary)]" />
          Confirm overwrite of existing tables
        </label>
      </div>
      <ErrorLine error={actions.run.error ?? actions.cancel.error} />
      <BackfillDialog open={backfillOpen} onOpenChange={setBackfillOpen} pending={actions.run.isPending}
        onStart={(b) => start({ backfill: b })} />

      {!runs.data?.length ? (
        <p className="text-[13px] text-faint">No runs yet. {pipeline.schedule !== "manual" && `It also runs ${scheduleText(pipeline)}.`}</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
          <ul className="flex max-h-[560px] flex-col gap-1 overflow-auto" aria-label="Run history">
            {runs.data.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => { setOpenId(r.id); setDebug(null); setCompareTo(null); onShowRun(r); }}
                  className={cn("flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[12px]", open?.id === r.id ? "border-line-strong bg-surface-2" : "border-line hover:bg-surface-2/60")}>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-text">{ago(r.created_at)}</span>
                    <span className="truncate text-faint">
                      {MODE_LABEL[r.mode] ?? r.mode} · {r.version_number ? `v${r.version_number}` : "draft"} · {formatMs(r.duration_ms)}{r.attempt > 1 ? ` · attempt ${r.attempt}` : ""}
                    </span>
                  </span>
                  <Chip tone={r.status}>{isWaitingRetry(r) ? "Retry waiting" : undefined}</Chip>
                </button>
              </li>
            ))}
          </ul>
          {open && (
            <div className="flex flex-col gap-4">
              <RunDetail run={open} label={label} nodes={nodes}
                onRetry={(ids) => start({ only_steps: ids, retry_of: open.id })}
                onCancel={() => actions.cancel.mutate(open.id)}
                onDebug={() => actions.debug.mutate(open.id, { onSuccess: setDebug })} debugging={actions.debug.isPending} debugError={actions.debug.error}
                aiEnabled={!!ai.data?.enabled} debug={debug} onApplyFix={(g, id) => { onApplyFix(g, id); setDebug(null); }} />
              {open.backfill_id && <BackfillStatus pipelineId={pipeline.id} backfillId={open.backfill_id} onOpen={(id) => setOpenId(id)} />}
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <GitCompare className="size-4 text-faint" aria-hidden />
                <span className="text-muted">Compare with</span>
                <NativeSelect value={compareTo ?? ""} onChange={(e) => setCompareTo(e.target.value || null)} aria-label="Run to compare with" className="w-64">
                  <option value="">Choose a run</option>
                  {runs.data.filter((r) => r.id !== open.id).map((r) => <option key={r.id} value={r.id}>{ago(r.created_at)} · {r.status}{r.version_number ? ` · v${r.version_number}` : ""}</option>)}
                </NativeSelect>
              </div>
              {compareTo && <Comparison pipelineId={pipeline.id} a={compareTo} b={open.id} />}
            </div>
          )}
        </div>
      )}
      <InsightsPanel pipelineId={pipeline.id} label={label} />
    </section>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-line px-3 py-2" title={hint}>
      <p className="text-[11px] text-faint">{label}</p>
      <p className="text-[14px] font-medium tabular-nums text-text">{value}</p>
    </div>
  );
}

const n = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString());

function RunDetail({ run, label, nodes, onRetry, onCancel, onDebug, debugging, debugError, aiEnabled, debug, onApplyFix }: {
  run: PipelineRun; label: (id: string) => string; nodes: PNode[]; onRetry: (ids: string[]) => void; onCancel: () => void; onDebug: () => void;
  debugging: boolean; debugError: unknown; aiEnabled: boolean; debug: Debug | null; onApplyFix: (g: PGraph, actionId: string) => void;
}) {
  const failed = Object.entries(run.steps).filter(([, s]) => s.status === "failed").map(([id]) => id);
  const queuedMs = run.started_at ? new Date(run.started_at).getTime() - new Date(run.created_at).getTime() : null;
  const order = nodes.map((x) => x.id).filter((id) => run.steps[id]).concat(Object.keys(run.steps).filter((id) => !nodes.some((x) => x.id === id)));
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <Chip tone={run.status}>{isWaitingRetry(run) ? "Retry waiting" : undefined}</Chip>
        <span className="text-muted">
          {MODE_LABEL[run.mode] ?? run.mode}{run.target_node ? `: ${label(run.target_node)}` : ""} · {run.version_number ? `version ${run.version_number}` : "unpublished draft"} · {isWaitingRetry(run) ? "starts" : "started"} {run.trigger === "upstream" ? "after another pipeline succeeded" : run.trigger === "retry" ? "as an automatic retry" : run.trigger}
          {run.options?.partition ? ` · window ${run.options.partition.from} to ${run.options.partition.to}` : ""}
        </span>
        {(run.status === "queued" || run.status === "running") && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={onCancel} disabled={run.cancel_requested}><Square /> {run.cancel_requested ? "Stopping…" : "Cancel"}</Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="Duration" value={formatMs(run.duration_ms)} />
        <Metric label="Waited in queue" value={queuedMs != null && queuedMs >= 0 ? formatMs(queuedMs) : "—"} />
        <Metric label="Rows read" value={n(run.rows_read)} hint="Rows the source steps read" />
        <Metric label="Rows written" value={n(run.rows_written)} />
        <Metric label="Rows rejected" value={n(run.rows_rejected)} hint="Dropped by quality checks, or values that didn't convert" />
        <Metric label="Data read" value={run.bytes_read != null ? formatBytes(run.bytes_read) : "—"} hint="Size of the datasets the sources read" />
        <Metric label="Peak memory" value={run.peak_memory_bytes ? formatBytes(run.peak_memory_bytes) : "—"} hint="DuckDB's own memory accounting, sampled after each step" />
        <Metric label="Attempt" value={String(run.attempt)} />
      </div>
      {isWaitingRetry(run) && (
        <p className="text-[13px] text-muted">
          The run before this one failed. This automatic retry starts at about{" "}
          {new Date(run.not_before!).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} and repeats only the steps that didn’t finish.
        </p>
      )}
      {run.error && (
        <p className="text-[13px] text-accent">
          {run.error_category && <span className="mr-1 rounded bg-accent/10 px-1.5 py-0.5 text-[11px]">{CATEGORY_LABEL[run.error_category] ?? run.error_category}</span>}
          {run.error}
        </p>
      )}
      {run.status === "failed" && (
        <div className="flex flex-wrap gap-2">
          {failed.length > 0 && <Button variant="outline" size="sm" onClick={() => onRetry(failed)}><RotateCcw /> Retry failed steps</Button>}
          <Button variant="outline" size="sm" onClick={onDebug} disabled={!aiEnabled || debugging} title={aiEnabled ? undefined : "AI isn't set up on this server"}>
            {debugging ? <Loader2 className="animate-spin" /> : <Wand2 />} Debug with AI
          </Button>
        </div>
      )}
      <ErrorLine error={debugError} />
      {debug && (
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-bg p-3 text-[13px]">
          <p className="font-medium text-text">{debug.summary}</p>
          <p className="text-muted"><b className="text-text">Cause:</b> {debug.cause}</p>
          <p className="text-muted"><b className="text-text">Fix:</b> {debug.fix}</p>
          {debug.corrected_sql && <pre className="max-h-48 overflow-auto rounded border border-line p-2 font-mono text-[12px] text-text">{debug.corrected_sql}</pre>}
          {debug.graph && (
            <div className="flex flex-wrap items-center gap-2">
              <Chip tone={debug.valid ? "success" : "failed"}>{debug.valid ? "Fix checked against the real tables" : "The fix still has problems"}</Chip>
              <Button size="sm" onClick={() => onApplyFix(debug.graph!, debug.action_id)}>Apply fix to the canvas</Button>
              <span className="text-[12px] text-faint">Then save; the pipeline will need approval again.</span>
            </div>
          )}
        </div>
      )}
      <Timeline run={run} order={order} label={label} />
      <ol className="flex flex-col gap-2">
        {order.map((id) => <StepRow key={id} label={label(id)} s={run.steps[id]} />)}
      </ol>
    </div>
  );
}

/** Each step as a bar from when it started, as long as it took: where the time went. */
function Timeline({ run, order, label }: { run: PipelineRun; order: string[]; label: (id: string) => string }) {
  const t0 = run.started_at ? new Date(run.started_at).getTime() : null;
  const bars = order
    .map((id) => ({ id, s: run.steps[id] }))
    .filter(({ s }) => s?.started_at && s.duration_ms != null && t0 != null)
    .map(({ id, s }) => ({ id, start: new Date(s.started_at!).getTime() - t0!, ms: s.duration_ms!, status: s.status }));
  if (!bars.length) return null;
  const total = Math.max(run.duration_ms ?? 0, ...bars.map((b) => b.start + b.ms), 1);
  return (
    <div className="flex flex-col gap-1" aria-label="Execution timeline">
      <p className="text-[11px] font-medium uppercase tracking-wide text-faint">Timeline</p>
      {bars.map((b) => (
        <div key={b.id} className="grid grid-cols-[140px_1fr_64px] items-center gap-2 text-[12px]">
          <span className="truncate text-muted">{label(b.id)}</span>
          <div className="relative h-3 rounded bg-surface-2">
            <div
              className={cn("absolute h-3 rounded", b.status === "failed" ? "bg-accent" : b.status === "cancelled" ? "bg-line-strong" : "bg-highlight")}
              style={{ left: `${(b.start / total) * 100}%`, width: `${Math.max((b.ms / total) * 100, 0.8)}%` }}
            />
          </div>
          <span className="text-right tabular-nums text-faint">{formatMs(b.ms)}</span>
        </div>
      ))}
    </div>
  );
}

function StepRow({ label, s }: { label: string; s?: StepRun }) {
  if (!s) return null;
  return (
    <li className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <span className="font-medium text-text">{label}</span>
        <span className="flex flex-wrap items-center gap-2 text-[12px] text-faint">
          {s.rows_in != null && `${s.rows_in.toLocaleString()} in → `}{s.rows != null && `${s.rows.toLocaleString()} rows`}
          {!!s.rows_rejected && ` · ${s.rows_rejected.toLocaleString()} rejected`}
          {s.duration_ms != null && ` · ${formatMs(s.duration_ms)}`}{s.reused && " · reused"}
          <Chip tone={s.status === "not_run" ? "pending" : s.status} />
        </span>
      </div>
      {s.error && <p className="mt-1 text-[12px] text-accent">{s.error_category ? `${CATEGORY_LABEL[s.error_category] ?? s.error_category}: ` : ""}{s.error}</p>}
      {s.checks?.length ? (
        <ul className="mt-2 space-y-0.5 text-[12px]">
          {s.checks.map((c) => <li key={c.check} className={c.passed ? "text-muted" : "text-accent"}>{c.passed ? "✓" : "✗"} {c.check}{!c.passed && ` (${c.failed_rows} rows)`}</li>)}
        </ul>
      ) : null}
      {s.logs?.length ? (
        <details className="mt-2 text-[12px]" open={s.status === "failed"}>
          <summary className="cursor-pointer text-faint">Logs ({s.logs.length})</summary>
          <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-muted">{s.logs.join("\n")}</pre>
        </details>
      ) : null}
    </li>
  );
}

function Comparison({ pipelineId, a, b }: { pipelineId: string; a: string; b: string }) {
  const q = useCompare(pipelineId, a, b);
  if (q.isPending) return <p className="text-[13px] text-faint">Comparing…</p>;
  if (q.error) return <ErrorLine error={q.error} />;
  const c = q.data;
  const delta = (v: number | null, unit: (x: number) => string) => (v == null || v === 0 ? "" : `${v > 0 ? "+" : "−"}${unit(Math.abs(v))}`);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 text-[13px]">
      <p className="font-medium text-text">Earlier run (left) vs this run (right)</p>
      {c.definition && !c.definition.empty && <p className="text-muted">The definition changed between them: {c.definition.summary}.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-[12px]">
          <thead className="text-faint"><tr><th className="py-1 pr-3 font-medium">Step</th><th className="py-1 pr-3 font-medium">Rows</th><th className="py-1 pr-3 font-medium">Time</th><th className="py-1 font-medium">Status</th></tr></thead>
          <tbody className="divide-y divide-line">
            {c.steps.map((s) => (
              <tr key={s.id}>
                <td className="py-1.5 pr-3 text-text">{s.label}{!s.in[0] ? " (new)" : !s.in[1] ? " (removed)" : ""}</td>
                <td className="py-1.5 pr-3 tabular-nums">{n(s.a.rows)} → {n(s.b.rows)} <span className="text-faint">{delta(s.rows_change, (x) => x.toLocaleString())}</span></td>
                <td className="py-1.5 pr-3 tabular-nums">{formatMs(s.a.duration_ms ?? null)} → {formatMs(s.b.duration_ms ?? null)} <span className="text-faint">{delta(s.duration_change_ms, (x) => formatMs(x))}</span></td>
                <td className="py-1.5">{s.a.status ?? "—"} → {s.b.status ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function InsightsPanel({ pipelineId, label }: { pipelineId: string; label: (id: string) => string }) {
  const q = useInsights(pipelineId);
  if (!q.data || q.data.runs === 0) return null;
  const d = q.data;
  const max = Math.max(...d.trend.map((t) => t.duration_ms ?? 0), 1);
  return (
    <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4" aria-label="Run insights">
      <p className="flex items-center gap-2 text-sm font-medium text-text"><Activity className="size-4 text-highlight" aria-hidden /> Performance over the last {d.runs} runs</p>
      <div className="flex h-16 items-end gap-1" aria-label="Duration of each run, oldest first">
        {d.trend.map((t) => (
          <div key={t.id} title={`${ago(t.created_at)}: ${formatMs(t.duration_ms)} · ${t.status}`}
            className={cn("min-w-1.5 flex-1 rounded-t", t.status === "failed" ? "bg-accent" : t.status === "cancelled" ? "bg-line-strong" : "bg-highlight/70")}
            style={{ height: `${Math.max(((t.duration_ms ?? 0) / max) * 100, 4)}%` }} />
        ))}
      </div>
      <div className="grid gap-2 text-[13px] sm:grid-cols-3">
        <p className="text-muted">Failure rate: <b className="text-text">{d.failure_rate == null ? "—" : `${Math.round(d.failure_rate * 100)}%`}</b></p>
        <p className="text-muted">Bottleneck: <b className="text-text">{d.bottleneck ? `${label(d.bottleneck.id)} (${Math.round(d.bottleneck.share * 100)}% of the time)` : "none stands out"}</b></p>
        <p className="text-muted">Slow steps: <b className="text-text">{d.slow_steps.length ? d.slow_steps.map((s) => `${label(s.id)} (${s.times_slower}× its usual ${formatMs(s.median_ms)})`).join(", ") : "none"}</b></p>
      </div>
      {d.recommendation && (
        <p className="rounded-lg border border-line bg-bg p-3 text-[13px] text-muted">
          <b className="text-text">{d.recommendation.retry ? "Retrying may help. " : "Retrying alone won't fix it. "}</b>{d.recommendation.text}
        </p>
      )}
      <p className="text-[11px] text-faint">
        A step counts as slow at more than {d.rules.slow_factor}× its median over at least {d.rules.min_samples} earlier runs and {formatMs(d.rules.slow_min_ms)} extra. All figures come from recorded runs.
      </p>
    </section>
  );
}

function BackfillDialog({ open, onOpenChange, onStart, pending }: {
  open: boolean; onOpenChange: (o: boolean) => void; pending: boolean;
  onStart: (b: NonNullable<StartRun["backfill"]>) => void;
}) {
  const [column, setColumn] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [every, setEvery] = useState<"day" | "week" | "month" | "none">("day");
  const ok = column.trim() && start && end && end >= start;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Backfill a date range</DialogTitle></DialogHeader>
        <p className="text-[13px] text-muted">
          Runs the pipeline once per window, oldest first, with each source limited to that window. Each write step replaces only the rows inside the window.
        </p>
        <div className="grid gap-3">
          <label className="flex flex-col gap-1 text-[12px] text-faint">Date column in the sources<Input value={column} onChange={(e) => setColumn(e.target.value)} placeholder="ordered_at" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-[12px] text-faint">From<Input type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label className="flex flex-col gap-1 text-[12px] text-faint">To (included)<Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
          </div>
          <label className="flex flex-col gap-1 text-[12px] text-faint">
            One run per
            <NativeSelect value={every} onChange={(e) => setEvery(e.target.value as typeof every)}>
              <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="none">Whole range at once</option>
            </NativeSelect>
          </label>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!ok || pending} onClick={() => { onStart({ column: column.trim(), start, end, every }); onOpenChange(false); }}>Start backfill</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function BackfillStatus({ pipelineId, backfillId, onOpen }: { pipelineId: string; backfillId: string; onOpen: (runId: string) => void }) {
  const q = useBackfill(pipelineId, backfillId);
  const actions = usePipelineAction(pipelineId);
  if (!q.data) return null;
  const b = q.data;
  const redo = (b.status_counts.failed ?? 0) + (b.status_counts.cancelled ?? 0);
  const pending = (b.status_counts.queued ?? 0) + (b.status_counts.running ?? 0);
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line bg-surface p-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text">Backfill: {b.windows} windows</span>
        <span className="text-muted">{Object.entries(b.status_counts).map(([k, v]) => `${v} ${k}`).join(" · ")}</span>
        <span className="ml-auto flex gap-2">
          {redo > 0 && pending === 0 && <Button size="sm" variant="outline" onClick={() => actions.rerunBackfill.mutate(backfillId)} disabled={actions.rerunBackfill.isPending}><RotateCcw /> Rerun {redo} failed</Button>}
          {pending > 0 && <Button size="sm" variant="outline" onClick={() => actions.cancelBackfill.mutate(backfillId)} disabled={actions.cancelBackfill.isPending}><Square /> Cancel backfill</Button>}
        </span>
      </div>
      <ErrorLine error={actions.rerunBackfill.error ?? actions.cancelBackfill.error} />
      <div className="flex flex-wrap gap-1">
        {b.runs.map((r) => (
          <button key={r.id} type="button" onClick={() => onOpen(r.id)} title={`${r.options?.partition?.from} to ${r.options?.partition?.to}: ${r.status}`}
            className={cn("rounded px-2 py-1 text-[11px] tabular-nums",
              r.status === "success" ? "bg-success/15 text-success" : r.status === "failed" ? "bg-accent/15 text-accent" : r.status === "running" ? "bg-highlight/15 text-highlight" : "bg-surface-2 text-faint")}>
            {r.options?.partition?.from}
          </button>
        ))}
      </div>
    </div>
  );
}
