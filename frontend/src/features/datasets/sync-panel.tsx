"use client";

import { formatDistanceToNow } from "date-fns";
import { CheckCircle2, CircleAlert, CircleSlash, CircleX, History, LoaderCircle, RotateCcw, Square } from "lucide-react";
import { useEffect, useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { Dataset } from "./api";
import {
  useSourceColumns,
  useSyncMutations,
  useSyncRuns,
  useSyncSettings,
  type SyncRun,
  type SyncSettings,
  type SyncStrategy,
} from "./sync-api";

const nf = new Intl.NumberFormat();
const ORDER: SyncStrategy[] = ["full", "append", "upsert"];

/** How a connected dataset syncs, what each way of syncing can and can't see, and every sync so far. */
export function SyncPanel({ dataset, canEdit }: { dataset: Dataset; canEdit: boolean }) {
  const settings = useSyncSettings(dataset.id);
  if (settings.isPending) return <Skeleton className="h-64 w-full" />;
  if (settings.isError) return <InlineAlert tone="error">{settings.error.message}</InlineAlert>;
  return (
    <div className="grid gap-8">
      <SettingsForm dataset={dataset} settings={settings.data} canEdit={canEdit} />
      <RunHistory dataset={dataset} canEdit={canEdit} />
    </div>
  );
}

function SettingsForm({ dataset, settings, canEdit }: { dataset: Dataset; settings: SyncSettings; canEdit: boolean }) {
  const [strategy, setStrategy] = useState<SyncStrategy>(settings.strategy);
  const [cursor, setCursor] = useState(settings.config.cursor ?? "");
  const [key, setKey] = useState<string[]>(settings.config.primary_key ?? []);
  const [deletes, setDeletes] = useState(!!settings.config.detect_deletes);
  const [lookback, setLookback] = useState(String(settings.config.lookback_minutes ?? 0));
  const [picked, setPicked] = useState<string[]>(settings.config.columns ?? []);
  const [editing, setEditing] = useState(false);
  const columns = useSourceColumns(dataset.id, editing);
  const { save, backfill } = useSyncMutations(dataset.id);
  useEffect(() => setStrategy(settings.strategy), [settings.strategy]);

  const info = settings.strategies[strategy];
  const incremental = strategy !== "full";
  const offered = ORDER.filter((s) => s === "full" || settings.capabilities.incremental);
  const cursorChoices = (columns.data ?? []).filter((c) => c.type === "number" || c.type === "date" || c.type === null);
  const toggle = (list: string[], name: string, on: boolean) => (on ? [...new Set([...list, name])] : list.filter((n) => n !== name));

  return (
    <section aria-labelledby="sync-how" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="sync-how" className="text-base font-semibold">How this dataset syncs</h2>
          <p className="text-sm text-muted">
            {settings.watermark
              ? <>Newest row synced: <span className="font-mono text-text">{settings.watermark.value}</span>. The next sync starts from there.</>
              : "Each sync reads the whole table."}
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            {settings.strategy !== "full" && (
              <Button variant="outline" onClick={() => backfill.mutate()} disabled={backfill.isPending} title="Read the whole source again, then carry on incrementally">
                <RotateCcw className={backfill.isPending ? "animate-spin" : ""} /> {backfill.isPending ? "Starting…" : "Backfill"}
              </Button>
            )}
            {!editing && <Button variant="outline" onClick={() => setEditing(true)}>Change</Button>}
          </div>
        )}
      </div>

      <div role="radiogroup" aria-label="Sync strategy" className="grid gap-3 md:grid-cols-3">
        {offered.map((s) => {
          const option = settings.strategies[s];
          const selected = s === strategy;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!editing}
              onClick={() => setStrategy(s)}
              className={cn(
                "grid gap-2 rounded-lg border p-4 text-left text-sm transition-colors disabled:cursor-default",
                selected ? "border-primary bg-surface-2" : "border-line hover:border-line-strong",
              )}
            >
              <span className="font-medium">{option.label}</span>
              <span className="text-muted">{option.summary}</span>
              <span className="text-xs text-muted">Picks up: {option.detects.join(", ")}</span>
            </button>
          );
        })}
      </div>

      <div className="rounded-lg border border-line bg-surface-2/40 p-4 text-sm">
        <p className="mb-2 font-medium">What “{info.label}” can&apos;t do</p>
        <ul className="grid list-disc gap-1 pl-5 text-muted">
          {info.limits.map((l) => <li key={l}>{l}</li>)}
          {!settings.capabilities.cdc && incremental && (
            <li>Changes are found by re-reading rows, not from the database&apos;s change log (CDC isn&apos;t available for this connection).</li>
          )}
        </ul>
      </div>

      {editing && (
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              {
                strategy,
                cursor: incremental ? cursor || null : null,
                primary_key: incremental ? key : [],
                detect_deletes: strategy === "upsert" && deletes,
                lookback_minutes: strategy === "upsert" ? Number(lookback) || 0 : 0,
                columns: picked,
              },
              { onSuccess: () => setEditing(false) },
            );
          }}
        >
          {columns.isPending && <Skeleton className="h-24 w-full" />}
          {columns.isError && <InlineAlert tone="error">{columns.error.message}</InlineAlert>}
          {columns.data && (
            <>
              {incremental && (
                <div className="grid gap-4 md:grid-cols-2">
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Cursor column</span>
                    <NativeSelect value={cursor} onChange={(e) => setCursor(e.target.value)} required>
                      <option value="">Pick a column…</option>
                      {cursorChoices.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                    </NativeSelect>
                    <span className="text-xs text-muted">
                      {strategy === "append" ? "Grows for every new row: an id or a created-at time." : "Changes whenever a row changes: an updated-at time."}
                    </span>
                  </label>
                  {strategy === "upsert" && (
                    <label className="grid gap-1 text-sm">
                      <span className="font-medium">Lookback window (minutes)</span>
                      <Input type="number" min={0} max={10080} value={lookback} onChange={(e) => setLookback(e.target.value)} />
                      <span className="text-xs text-muted">Re-reads this much before the checkpoint to catch rows committed late.</span>
                    </label>
                  )}
                </div>
              )}
              {incremental && (
                <fieldset className="grid gap-2 text-sm">
                  <legend className="mb-1 font-medium">Primary key {strategy === "append" && <span className="font-normal text-muted">(optional: skips rows already synced)</span>}</legend>
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    {columns.data.filter((c) => c.type !== "category").map((c) => (
                      <label key={c.name} className="flex items-center gap-2">
                        <Checkbox checked={key.includes(c.name)} onCheckedChange={(on) => setKey(toggle(key, c.name, !!on))} /> {c.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {strategy === "upsert" && settings.capabilities.delete_detection && (
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={deletes} onCheckedChange={(on) => setDeletes(!!on)} className="mt-0.5" />
                  <span>
                    <span className="font-medium">Detect deletes</span>
                    <span className="block text-xs text-muted">
                      Reads every primary key on each sync and removes rows that are gone. Nothing is deleted if the keys don&apos;t line up.
                    </span>
                  </span>
                </label>
              )}
              <fieldset className="grid gap-2 text-sm">
                <legend className="mb-1 font-medium">Columns <span className="font-normal text-muted">(none ticked = every column)</span></legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {columns.data.map((c) => (
                    <label key={c.name} className="flex items-center gap-2">
                      <Checkbox checked={picked.includes(c.name)} onCheckedChange={(on) => setPicked(toggle(picked, c.name, !!on))} /> {c.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          {save.isError && <InlineAlert tone="error">{save.error.message}</InlineAlert>}
          <p className="text-xs text-muted">Changing the strategy, cursor, key or columns makes the next sync read everything once.</p>
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !columns.data}>{save.isPending ? "Checking with the source…" : "Save"}</Button>
            <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </form>
      )}
      {backfill.isError && <InlineAlert tone="error">{backfill.error.message}</InlineAlert>}
      {backfill.isSuccess && <InlineAlert tone="info">Backfill started: the whole source is being read again.</InlineAlert>}
    </section>
  );
}

const STATUS = {
  running: { icon: LoaderCircle, tone: "text-muted animate-spin", label: "Running" },
  success: { icon: CheckCircle2, tone: "text-success", label: "Succeeded" },
  failed: { icon: CircleX, tone: "text-accent", label: "Failed" },
  cancelled: { icon: CircleSlash, tone: "text-faint", label: "Cancelled" },
} as const;

function RunHistory({ dataset, canEdit }: { dataset: Dataset; canEdit: boolean }) {
  const runs = useSyncRuns(dataset.id);
  const { cancel } = useSyncMutations(dataset.id);
  return (
    <section aria-labelledby="sync-history" className="grid gap-3">
      <h2 id="sync-history" className="flex items-center gap-2 text-base font-semibold"><History className="size-4" aria-hidden /> Sync history</h2>
      {runs.isPending && <Skeleton className="h-32 w-full" />}
      {runs.isError && <InlineAlert tone="error">{runs.error.message}</InlineAlert>}
      {runs.data?.length === 0 && <p className="text-sm text-muted">No syncs yet.</p>}
      <ol className="grid gap-2">
        {runs.data?.map((r) => (
          <RunRow key={r.id} run={r} canCancel={canEdit} onCancel={() => cancel.mutate(r.id)} cancelling={cancel.isPending} />
        ))}
      </ol>
      {cancel.isError && <InlineAlert tone="error">{cancel.error.message}</InlineAlert>}
    </section>
  );
}

function RunRow({ run, canCancel, onCancel, cancelling }: { run: SyncRun; canCancel: boolean; onCancel: () => void; cancelling: boolean }) {
  const s = STATUS[run.status];
  const changed = [
    run.rows_inserted && `${nf.format(run.rows_inserted)} added`,
    run.rows_updated && `${nf.format(run.rows_updated)} updated`,
    run.rows_deleted && `${nf.format(run.rows_deleted)} deleted`,
    run.duplicates_skipped && `${nf.format(run.duplicates_skipped)} duplicates skipped`,
  ].filter(Boolean);
  const change = run.schema_change;
  return (
    <li className="rounded-lg border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <s.icon className={cn("size-4 shrink-0", s.tone)} aria-hidden />
        <span className="font-medium">{s.label}</span>
        <span className="text-muted">
          {run.trigger === "backfill" ? "Backfill" : run.trigger === "create" ? "First sync" : "Sync"} · {formatDistanceToNow(new Date(run.started_at), { addSuffix: true })}
          {run.duration_ms != null && ` · ${(run.duration_ms / 1000).toFixed(1)} s`}
          {run.attempts > 1 && ` · ${run.attempts} attempts`}
        </span>
        <span className="text-muted">· {nf.format(run.rows_read)} rows read</span>
        {run.status === "running" && canCancel && !run.cancel_requested && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={onCancel} disabled={cancelling}><Square /> Cancel</Button>
        )}
        {run.status === "running" && run.cancel_requested && <span className="ml-auto text-muted">Stopping after this batch…</span>}
      </div>
      {run.status === "success" && (
        <p className="mt-1 text-muted">
          {changed.length ? changed.join(", ") : "No changes"}
          {run.reconciliation === "match" && <> · <span className="text-success">source and dataset both have {nf.format(run.target_rows ?? 0)} rows</span></>}
          {run.reconciliation === "mismatch" && <> · <span className="text-warning">source {nf.format(run.source_rows ?? 0)} rows, dataset {nf.format(run.target_rows ?? 0)}</span></>}
          {run.watermark_after && <> · checkpoint <span className="font-mono">{run.watermark_after}</span></>}
        </p>
      )}
      {run.error && <p className="mt-1 text-accent">{run.error}</p>}
      {change && (
        <p className="mt-1 text-muted">
          Schema change:{" "}
          {[
            change.added.length && `added ${change.added.join(", ")}`,
            change.removed.length && `removed ${change.removed.join(", ")}`,
            ...change.type_changed.map((t) => `${t.name} ${t.from} → ${t.to}`),
          ].filter(Boolean).join("; ")}
        </p>
      )}
      {run.notes?.map((n) => <p key={n} className="mt-1 text-muted">{n}</p>)}
      {run.error_samples && run.error_samples.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-warning">
            <CircleAlert className="mr-1 inline size-3.5" aria-hidden />
            {nf.format(run.rows_with_errors)} rows with values that didn&apos;t fit
          </summary>
          <table className="mt-2 w-full text-left text-xs">
            <thead className="text-muted"><tr><th className="py-1 pr-3 font-medium">Column</th><th className="py-1 pr-3 font-medium">Value</th><th className="py-1 font-medium">Problem</th></tr></thead>
            <tbody>
              {run.error_samples.map((e, i) => (
                <tr key={i} className="border-t border-line"><td className="py-1 pr-3">{e.column}</td><td className="py-1 pr-3 font-mono">{e.value}</td><td className="py-1">{e.problem}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </li>
  );
}
