"use client";

import { formatDistanceToNow } from "date-fns";
import { CheckCircle2, ChevronDown, CircleAlert, CircleX, Download, FlaskConical, LoaderCircle, Lock, Play, Plus, ShieldCheck, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/app/empty-state";
import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { AnomalyChart } from "./anomaly-chart";
import { useDatasets, type Dataset } from "./api";
import { qualityExportUrl, useQuality, useQualityHistory, useQualityMutations, type QualityRun, type Rule, type RuleInput, type RuleKind, type RuleResult } from "./platform-api";

const KINDS: { value: RuleKind; label: string; hint: string; column: boolean; types?: string[] }[] = [
  { value: "not_null", label: "No blanks", hint: "Every row has a value", column: true },
  { value: "unique", label: "Unique", hint: "No value appears twice", column: true },
  { value: "accepted_values", label: "Allowed values", hint: "Only values from a list", column: true },
  { value: "range", label: "Within range", hint: "Numbers between a min and max", column: true, types: ["number"] },
  { value: "regex", label: "Matches a pattern", hint: "Like an email or a code format", column: true },
  { value: "freshness", label: "Fresh data", hint: "The newest date isn't too old", column: true, types: ["date"] },
  { value: "row_count", label: "Row count", hint: "The table isn't unexpectedly small or big", column: false },
  { value: "sql", label: "Custom SQL", hint: "A SELECT that returns the bad rows", column: false },
  { value: "type_valid", label: "Valid data type", hint: "Values read as numbers, dates, yes/no or emails", column: true },
  { value: "references", label: "Exists in another dataset", hint: "Ids match a column elsewhere (referential integrity)", column: true },
  { value: "duplicate_rows", label: "No duplicate rows", hint: "Whole rows, or chosen columns, aren't repeated", column: false },
  { value: "distribution", label: "Distribution drift", hint: "The mix of values doesn't shift suddenly (PSI)", column: true },
  { value: "anomaly", label: "Unusual change", hint: "Learns the normal row count or daily total and flags spikes and drops", column: false },
];
const MEASURES = [
  { value: "rows", label: "Row count, at each check" },
  { value: "count", label: "Rows per day" },
  { value: "sum", label: "Daily total of a number column" },
  { value: "average", label: "Daily average of a number column" },
] as const;
const TYPES = ["number", "integer", "date", "timestamp", "boolean", "email"] as const;

const STATUS = {
  pass: { icon: CheckCircle2, tone: "text-success", label: "Passed" },
  warn: { icon: TriangleAlert, tone: "text-warning", label: "Warnings" },
  fail: { icon: CircleX, tone: "text-accent", label: "Failed" },
  error: { icon: CircleAlert, tone: "text-faint", label: "Couldn't run" },
} as const;

function StatusIcon({ status, className }: { status: keyof typeof STATUS; className?: string }) {
  const s = STATUS[status];
  return (
    <>
      <s.icon className={cn("size-4 shrink-0", s.tone, className)} aria-hidden />
      <span className="sr-only">{s.label}: </span>
    </>
  );
}

function AddRule({ dataset, onAdd, pending, error, onTest, testing, tested, testError }: {
  dataset: Dataset; onAdd: (r: RuleInput) => void; pending: boolean; error?: string;
  onTest: (r: RuleInput) => void; testing: boolean; tested?: RuleResult; testError?: string;
}) {
  const [kind, setKind] = useState<RuleKind>("not_null");
  const [blocking, setBlocking] = useState(false);
  const [refDs, setRefDs] = useState("");
  const [refCol, setRefCol] = useState("");
  const others = (useDatasets().data ?? []).filter((d) => d.id !== dataset.id);
  const target = others.find((d) => d.id === refDs);
  const [column, setColumn] = useState(dataset.columns[0]?.name ?? "");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [severity, setSeverity] = useState<"error" | "warn">("error");
  const [measure, setMeasure] = useState<(typeof MEASURES)[number]["value"]>("rows");
  const [sensitivity, setSensitivity] = useState("normal");
  const dateCols = dataset.columns.filter((c) => c.type === "date");
  const numberCols = dataset.columns.filter((c) => c.type === "number");
  const [dateCol, setDateCol] = useState("");
  const [numCol, setNumCol] = useState("");
  const meta = KINDS.find((k) => k.value === kind)!;
  const columns = dataset.columns.filter((c) => !meta.types || meta.types.includes(c.type));
  const col = columns.some((c) => c.name === column) ? column : (columns[0]?.name ?? "");
  const num = (v: string) => (v.trim() === "" ? null : Number(v));

  const build = (): RuleInput => {
    const params: Record<string, unknown> =
      kind === "type_valid"
        ? { type: a || "number" }
        : kind === "references"
          ? { dataset_id: refDs, column: refCol || target?.columns[0]?.name || "" }
          : kind === "duplicate_rows"
            ? { columns: a.split(",").map((v) => v.trim()).filter(Boolean) }
            : kind === "distribution"
              ? { max_psi: Number(a || 0.2) }
            : kind === "anomaly"
              ? { measure, sensitivity, ...(measure !== "rows" ? { date_column: dateCol || dateCols[0]?.name || "" } : {}) }
              : kind === "accepted_values"
        ? { values: a.split(",").map((v) => v.trim()).filter(Boolean) }
        : kind === "range" || kind === "row_count"
          ? { min: num(a), max: num(b) }
          : kind === "regex"
            ? { pattern: a }
            : kind === "freshness"
              ? { max_age_days: Number(a || 1) }
              : kind === "sql"
                ? { sql: a }
                : {};
    const column = meta.column ? col : kind === "anomaly" && (measure === "sum" || measure === "average") ? numCol || numberCols[0]?.name || null : null;
    return { kind, column, params, severity, blocking };
  };
  const submit = () => onAdd(build());

  return (
    <form
      className="flex flex-col gap-3 rounded-[8px] border border-line bg-surface p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
        <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
          Check
          <NativeSelect value={kind} onChange={(e) => (setKind(e.target.value as RuleKind), setA(""), setB(""))}>
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label} — {k.hint}
              </option>
            ))}
          </NativeSelect>
        </label>
        {meta.column && (
          <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
            Column
            <NativeSelect value={col} onChange={(e) => setColumn(e.target.value)}>
              {columns.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </NativeSelect>
          </label>
        )}
        <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
          If it fails
          <NativeSelect value={severity} onChange={(e) => setSeverity(e.target.value as "error" | "warn")}>
            <option value="error">Fail the check</option>
            <option value="warn">Just warn</option>
          </NativeSelect>
        </label>
      </div>
      {kind === "accepted_values" && <Input value={a} onChange={(e) => setA(e.target.value)} placeholder="paid, refunded, pending" aria-label="Allowed values, comma separated" />}
      {(kind === "range" || kind === "row_count") && (
        <div className="grid grid-cols-2 gap-3">
          <Input inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} placeholder="Minimum" aria-label="Minimum" />
          <Input inputMode="decimal" value={b} onChange={(e) => setB(e.target.value)} placeholder="Maximum" aria-label="Maximum" />
        </div>
      )}
      {kind === "regex" && <Input value={a} onChange={(e) => setA(e.target.value)} placeholder="[^@]+@[^@]+\.[a-z]+" aria-label="Pattern" className="font-mono" />}
      {kind === "freshness" && <Input inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} placeholder="Days, e.g. 1" aria-label="Maximum age in days" />}
      {kind === "sql" && (
        <textarea
          value={a}
          onChange={(e) => setA(e.target.value)}
          rows={3}
          placeholder="SELECT * FROM orders WHERE amount < 0"
          aria-label="SQL returning the rows that break the rule"
          className="rounded-[6px] border border-line bg-bg px-3 py-2 font-mono text-[13px] text-text outline-none focus:border-highlight"
        />
      )}
      {kind === "type_valid" && (
        <NativeSelect value={a || "number"} onChange={(e) => setA(e.target.value)} aria-label="Type every value should have">
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </NativeSelect>
      )}
      {kind === "references" && (
        <div className="grid grid-cols-2 gap-3">
          <NativeSelect value={refDs} onChange={(e) => (setRefDs(e.target.value), setRefCol(""))} aria-label="Dataset the values must exist in">
            <option value="">Choose a dataset</option>
            {others.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </NativeSelect>
          <NativeSelect value={refCol} onChange={(e) => setRefCol(e.target.value)} aria-label="Column in that dataset" disabled={!target}>
            {(target?.columns ?? []).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </NativeSelect>
        </div>
      )}
      {kind === "duplicate_rows" && <Input value={a} onChange={(e) => setA(e.target.value)} placeholder="Columns to compare, comma separated (empty = whole rows)" aria-label="Columns to compare" />}
      {kind === "distribution" && (
        <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
          Largest shift allowed (PSI)
          <Input inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} placeholder="0.2" aria-label="Maximum PSI" />
          <span className="text-faint">The first run records the baseline. Under 0.1 is usually stable, 0.1–0.25 a moderate shift, over 0.25 a large one.</span>
        </label>
      )}
      {kind === "anomaly" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
            Watch
            <NativeSelect value={measure} onChange={(e) => setMeasure(e.target.value as typeof measure)}>
              {MEASURES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </NativeSelect>
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
            Sensitivity
            <NativeSelect value={sensitivity} onChange={(e) => setSensitivity(e.target.value)}>
              <option value="low">Low: only big swings</option>
              <option value="normal">Normal</option>
              <option value="high">High: smaller changes too</option>
            </NativeSelect>
          </label>
          {measure !== "rows" && (
            <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
              Date column
              <NativeSelect value={dateCol || dateCols[0]?.name || ""} onChange={(e) => setDateCol(e.target.value)} disabled={!dateCols.length}>
                {dateCols.length ? dateCols.map((c) => <option key={c.name}>{c.name}</option>) : <option value="">No date columns</option>}
              </NativeSelect>
            </label>
          )}
          {(measure === "sum" || measure === "average") && (
            <label className="flex flex-col gap-1.5 text-[12.5px] text-muted">
              Number column
              <NativeSelect value={numCol || numberCols[0]?.name || ""} onChange={(e) => setNumCol(e.target.value)} disabled={!numberCols.length}>
                {numberCols.length ? numberCols.map((c) => <option key={c.name}>{c.name}</option>) : <option value="">No number columns</option>}
              </NativeSelect>
            </label>
          )}
          <p className="text-[12px] text-faint sm:col-span-2">
            No limits to set: the check learns the usual range from {measure === "rows" ? "earlier checks" : "earlier days"} and needs 7 {measure === "rows" ? "checks" : "days"} before it can judge. Today is left out until it&apos;s over.
          </p>
        </div>
      )}
      <label className="flex items-start gap-2 text-[13px] text-muted">
        <input type="checkbox" checked={blocking} onChange={(e) => setBlocking(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
        <span><span className="text-text">Block downstream when it fails</span> — pipelines, derived datasets and dynamic tables that read this dataset stop until the checks pass.</span>
      </label>
      {error && <p className="text-[13px] text-accent">{error}</p>}
      {testError && <p className="text-[13px] text-accent">{testError}</p>}
      {tested && (
        <p className="rounded-[6px] bg-surface-2/60 px-3 py-2 text-[13px] text-muted">
          <StatusIcon status={tested.status === "fail" && severity === "warn" ? "warn" : tested.status} className="mr-1 inline" />
          Test on the current data: {tested.message || (tested.failed ? `${tested.failed.toLocaleString()} rows fail` : "every row passes")}. Nothing was saved.
        </p>
      )}
      {tested?.anomaly && tested.anomaly.series.length > 1 && <AnomalyChart data={tested.anomaly} />}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={testing} onClick={() => onTest(build())}>
          {testing ? <LoaderCircle className="animate-spin" /> : <FlaskConical />} Test
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          <Plus /> {pending ? "Adding…" : "Add check"}
        </Button>
      </div>
    </form>
  );
}

function ResultRow({ r }: { r: RuleResult }) {
  const [open, setOpen] = useState(false);
  const cols = r.sample.length ? Object.keys(r.sample[0]).slice(0, 6) : [];
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-start gap-2.5">
        <StatusIcon status={r.status === "fail" && r.severity === "warn" ? "warn" : r.status === "fail" ? "fail" : r.status} className="mt-0.5" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[14px] text-text">{r.description}</span>
          <span className="text-[12.5px] text-faint">{r.message}</span>
          {r.anomaly && r.anomaly.series.length > 1 && (
            <div className="mt-2">
              <AnomalyChart data={r.anomaly} />
            </div>
          )}
        </div>
        {r.sample.length > 0 && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex items-center gap-1 text-[12.5px] text-highlight hover:underline">
            {open ? "Hide" : "Show"} rows <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
          </button>
        )}
      </div>
      {open && (
        <div className="overflow-x-auto rounded-[6px] border border-line">
          <table className="w-full text-left text-[12.5px]">
            <thead className="bg-surface-2 text-muted">
              <tr>
                {cols.map((c) => (
                  <th key={c} className="px-2.5 py-1.5 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.sample.map((row, i) => (
                <tr key={i}>
                  {cols.map((c) => (
                    <td key={c} className="max-w-[200px] truncate px-2.5 py-1.5 text-text">
                      {row[c] === null || row[c] === undefined ? <span className="text-faint">blank</span> : String(row[c])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </li>
  );
}

function LastRun({ run, datasetId }: { run: QualityRun; datasetId: string }) {
  const failed = run.results.filter((r) => r.status === "fail").length;
  return (
    <section aria-labelledby="last-run" className="overflow-hidden rounded-[8px] border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
        <StatusIcon status={run.status} />
        <h3 id="last-run" className="text-[14.5px] font-semibold text-text">
          {run.status === "pass" ? "All checks passed" : run.status === "error" ? "The checks couldn't run" : `${failed} check${failed === 1 ? "" : "s"} failed`}
        </h3>
        <span className="text-[12.5px] text-faint">
          {run.trigger === "manual" ? "Run by hand" : run.trigger === "refresh" ? "After a refresh" : "Daily check"} ·{" "}
          {formatDistanceToNow(new Date(run.created_at), { addSuffix: true })}
        </span>
        <a href={qualityExportUrl(datasetId, run.id)} download className="ml-auto flex items-center gap-1 text-[12.5px] text-highlight hover:underline">
          <Download className="size-3.5" aria-hidden /> Export report
        </a>
      </header>
      <ul className="divide-y divide-line">
        {run.results.map((r, i) => (
          <ResultRow key={r.rule_id ?? i} r={r} />
        ))}
      </ul>
    </section>
  );
}

/** Data quality checks: add rules (or accept suggestions), run them, and see which rows break them. */
export function QualityPanel({ dataset, canEdit }: { dataset: Dataset; canEdit: boolean }) {
  const { data, isPending, error } = useQuality(dataset.id);
  const m = useQualityMutations(dataset.id);
  const [adding, setAdding] = useState(false);
  if (isPending) return <Skeleton className="h-64 rounded-[8px]" />;
  if (error) return <InlineAlert>{error.message}</InlineAlert>;
  const last = data.runs[0];

  return (
    <div className="flex flex-col gap-6">
      <ScoreCard dataset={dataset} score={data.score} columns={data.column_scores} scoring={data.scoring} blocked={data.blocked} />
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <h2 className="type-section">Checks</h2>
            <p className="text-[13px] text-muted">Run after every refresh and once a day. A failed check notifies your workspace.</p>
          </div>
          <div className="flex gap-2">
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setAdding((v) => !v)}>
                <Plus /> Add a check
              </Button>
            )}
            <Button size="sm" onClick={() => m.run.mutate()} disabled={!data.rules.length || m.run.isPending}>
              {m.run.isPending ? <LoaderCircle className="animate-spin" /> : <Play />} Run checks
            </Button>
          </div>
        </div>
        {m.run.isError && <InlineAlert>{m.run.error.message}</InlineAlert>}
        {adding && canEdit && (
          <AddRule
            dataset={dataset}
            pending={m.add.isPending}
            error={m.add.error?.message}
            onAdd={(r) => m.add.mutate(r, { onSuccess: () => (setAdding(false), m.test.reset()) })}
            onTest={(r) => m.test.mutate(r)}
            testing={m.test.isPending}
            tested={m.test.data}
            testError={m.test.error?.message}
          />
        )}
        {data.rules.length === 0 ? (
          <EmptyState
            compact
            icon={<ShieldCheck />}
            title="No checks yet"
            description="Checks catch bad data before it reaches a dashboard: blanks, duplicates, values out of range, data that stopped arriving."
          />
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-[8px] border border-line bg-surface">
            {data.rules.map((r: Rule) => {
              const result = last?.results.find((x) => x.rule_id === r.id);
              return (
                <li key={r.id} className={cn("flex items-center gap-3 px-4 py-2.5", !r.enabled && "opacity-60")}>
                  {result ? <StatusIcon status={result.status === "fail" && r.severity === "warn" ? "warn" : result.status} /> : <span className="size-4 rounded-full border border-line-strong" aria-hidden />}
                  <span className="min-w-0 flex-1 truncate text-[14px] text-text">{r.description}</span>
                  <span className={cn("rounded-[4px] px-1.5 py-0.5 text-[11px]", r.severity === "error" ? "bg-accent/10 text-accent" : "bg-warning/10 text-warning")}>
                    {r.severity === "error" ? "Fails" : "Warns"}
                  </span>
                  {r.blocking && (
                    <span className="flex items-center gap-1 rounded-[4px] bg-accent/10 px-1.5 py-0.5 text-[11px] text-accent" title="A failure stops downstream pipelines and refreshes">
                      <Lock className="size-3" aria-hidden /> Blocks
                    </span>
                  )}
                  {canEdit && (
                    <>
                      <button type="button" onClick={() => m.update.mutate({ ruleId: r.id, blocking: !r.blocking })} className="text-[12.5px] text-muted hover:text-text">
                        {r.blocking ? "Don't block" : "Block downstream"}
                      </button>
                      <button type="button" onClick={() => m.update.mutate({ ruleId: r.id, enabled: !r.enabled })} className="text-[12.5px] text-muted hover:text-text">
                        {r.enabled ? "Pause" : "Resume"}
                      </button>
                      <button type="button" aria-label={`Delete check: ${r.description}`} onClick={() => m.remove.mutate(r.id)} className="rounded p-1 text-faint hover:text-accent">
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {last && <LastRun run={last} datasetId={dataset.id} />}
      </div>

      <aside className="flex min-w-0 flex-col gap-4">
        {canEdit && data.suggestions.length > 0 && (
          <section className="flex flex-col gap-2.5 rounded-[8px] border border-line bg-surface p-4" aria-labelledby="suggested">
            <h3 id="suggested" className="flex items-center gap-2 text-[14px] font-semibold text-text">
              <Sparkles className="size-4 text-highlight" aria-hidden /> Suggested from the data
            </h3>
            <ul className="flex flex-col gap-2">
              {data.suggestions.map((s) => (
                <li key={`${s.kind}-${s.column}`} className="flex items-start gap-2.5 rounded-[6px] bg-surface-2/60 px-3 py-2">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-[13px] text-text">{s.description}</span>
                    <span className="text-[12px] text-faint">{s.why}</span>
                  </span>
                  <Button size="sm" variant="outline" disabled={m.add.isPending} onClick={() => m.add.mutate({ kind: s.kind, column: s.column, params: s.params, severity: s.severity })}>
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Trend datasetId={dataset.id} />
        {data.runs.length > 1 && (
          <section className="flex flex-col gap-2 rounded-[8px] border border-line bg-surface p-4" aria-labelledby="history">
            <h3 id="history" className="text-[14px] font-semibold text-text">
              History
            </h3>
            <ol className="flex flex-col gap-1.5">
              {data.runs.map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-[13px]">
                  <StatusIcon status={r.status} />
                  <span className="text-text">{STATUS[r.status].label}</span>
                  <span className="ml-auto text-faint">{formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
      </aside>
    </div>
    </div>
  );
}

function ScoreCard({ dataset, score, columns, scoring, blocked }: { dataset: Dataset; score: number | null; columns: Record<string, number>; scoring: string; blocked: boolean }) {
  const tone = score == null ? "text-faint" : score >= 90 ? "text-success" : score >= 70 ? "text-warning" : "text-accent";
  const cols = Object.entries(columns).sort((a, b) => a[1] - b[1]);
  return (
    <section aria-label="Quality score" className="flex flex-col gap-3 rounded-[8px] border border-line bg-surface p-4">
      {blocked && (
        <p role="alert" className="flex items-start gap-2 rounded-[6px] bg-accent/10 px-3 py-2 text-[13px] text-text">
          <Lock className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
          A blocking check failed. Pipelines, derived datasets and dynamic tables that read “{dataset.name}” are paused until the checks pass again.
        </p>
      )}
      <div className="flex flex-wrap items-end gap-6">
        <div>
          <p className="text-[12px] text-faint">Quality score</p>
          <p className={cn("text-3xl font-semibold tabular-nums", tone)}>{score == null ? "—" : score}<span className="text-base text-faint">{score == null ? "" : " / 100"}</span></p>
        </div>
        {cols.length > 0 && (
          <div className="flex min-w-0 flex-1 flex-wrap gap-2">
            {cols.map(([c, v]) => (
              <span key={c} className="rounded-[4px] border border-line px-2 py-1 text-[12px]">
                <span className="text-muted">{c}</span> <span className={cn("tabular-nums", v >= 90 ? "text-success" : v >= 70 ? "text-warning" : "text-accent")}>{v}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <p className="text-[12px] text-faint">{score == null ? "No score yet: run the checks. " : ""}How it&apos;s calculated: {scoring}</p>
    </section>
  );
}

function Trend({ datasetId }: { datasetId: string }) {
  const q = useQualityHistory(datasetId);
  const points = (q.data ?? []).filter((p) => p.score != null);
  if (points.length < 2) return null;
  return (
    <section className="flex flex-col gap-2 rounded-[8px] border border-line bg-surface p-4" aria-labelledby="trend">
      <h3 id="trend" className="text-[14px] font-semibold text-text">Score over time</h3>
      <div className="flex h-20 items-end gap-1" aria-label="Quality score of each run, oldest first">
        {points.map((p) => (
          <div key={p.id} title={`${formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}: ${p.score}${p.blocked ? " (blocked)" : ""}`}
            className={cn("min-w-1.5 flex-1 rounded-t", p.blocked ? "bg-accent" : (p.score ?? 0) >= 90 ? "bg-success/70" : (p.score ?? 0) >= 70 ? "bg-warning/70" : "bg-accent/70")}
            style={{ height: `${Math.max(p.score ?? 0, 4)}%` }} />
        ))}
      </div>
    </section>
  );
}
