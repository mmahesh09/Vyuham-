"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRight, FilePlus2, Gauge, Loader2, Scale } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

import type { Param } from "./params";

export type PlanNode = { name: string; extra_info?: Record<string, unknown>; children?: PlanNode[] };

type Finding = {
  rule: string; severity: "high" | "medium" | "low" | "info"; title: string; issue: string; impact: string; fix: string;
  proposed_sql: string | null; evidence: Record<string, unknown>;
};
type Advice = { findings: Finding[]; plan: PlanNode[]; plan_error: string | null; not_checked: string[] };
type Comparison = { runs: number; median_ms: { original: number; improved: number }; all_ms: Record<string, number[]>; same_rows: boolean | null; note: string };

const TONE: Record<Finding["severity"], string> = {
  high: "bg-accent/15 text-accent", medium: "bg-warning/15 text-warning", low: "bg-surface-2 text-muted", info: "bg-surface-2 text-faint",
};

/** DuckDB's plan as a tree, top operator first, with the row estimates DuckDB used. */
export function PlanTree({ nodes, depth = 0 }: { nodes: PlanNode[]; depth?: number }) {
  return (
    <ul className={cn("flex flex-col gap-1", depth > 0 && "ml-4 border-l border-line pl-3")}>
      {nodes.map((n, i) => <PlanItem key={i} node={n} depth={depth} />)}
    </ul>
  );
}

function PlanItem({ node, depth }: { node: PlanNode; depth: number }) {
  const [open, setOpen] = useState(depth < 6);
  const info = node.extra_info ?? {};
  const est = info["Estimated Cardinality"];
  const table = (info["Table"] ?? info["Function"]) as string | undefined;
  const heavy = /CROSS_PRODUCT|NESTED_LOOP|BLOCKWISE_NL/.test(node.name);
  const detail = Object.entries(info).filter(([k]) => !["Estimated Cardinality", "Table", "Function"].includes(k));
  return (
    <li>
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-surface-2">
        {node.children?.length ? <ChevronRight className={cn("size-3 shrink-0 text-faint transition-transform", open && "rotate-90")} aria-hidden /> : <span className="w-3" />}
        <span className={cn("font-mono text-[12px] font-medium", heavy ? "text-accent" : "text-text")}>{node.name.replaceAll("_", " ")}</span>
        {table && <span className="truncate text-[12px] text-muted">{table}</span>}
        {est != null && <span className="ml-auto shrink-0 text-[11px] tabular-nums text-faint">~{Number(est).toLocaleString()} rows</span>}
      </button>
      {open && detail.length > 0 && (
        <dl className="ml-6 grid grid-cols-[auto_1fr] gap-x-3 text-[11px] text-faint">
          {detail.map(([k, v]) => (
            <div key={k} className="contents"><dt>{k}</dt><dd className="truncate font-mono" title={String(v)}>{Array.isArray(v) ? v.join(", ") : String(v)}</dd></div>
          ))}
        </dl>
      )}
      {open && node.children?.length ? <PlanTree nodes={node.children} depth={depth + 1} /> : null}
    </li>
  );
}

/** Findings for the query, with rewrites you can open or measure against the original. Never runs anything that writes. */
export function AdvisorPane({ sql, params, onOpenSql }: { sql: string; params: Param[]; onOpenSql: (sql: string) => void }) {
  const advice = useQuery({
    queryKey: ["sql", "advise", sql, JSON.stringify(params)],
    queryFn: () => api<Advice>("/sql/advise", { method: "POST", body: JSON.stringify({ sql, params }) }),
    staleTime: 30_000,
  });
  if (advice.isPending) return <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" /> Reading the query and its plan…</p>;
  if (advice.error) return <p className="font-mono text-[13px] text-accent">{advice.error.message}</p>;
  const d = advice.data;
  return (
    <div className="flex flex-col gap-3">
      {d.findings.length === 0 && <p className="text-sm text-muted">Nothing to improve was found in this query or its plan.</p>}
      {d.plan_error && <p className="text-[12px] text-faint">DuckDB couldn&apos;t plan this query ({d.plan_error}), so only the SQL itself was checked.</p>}
      {d.findings.map((f, i) => <FindingCard key={i} f={f} sql={sql} params={params} onOpenSql={onOpenSql} />)}
      <p className="text-[11px] text-faint">Not checked: {d.not_checked.join(" ")} No speed-up is promised: use Compare to measure a rewrite on your data.</p>
    </div>
  );
}

function FindingCard({ f, sql, params, onOpenSql }: { f: Finding; sql: string; params: Param[]; onOpenSql: (sql: string) => void }) {
  const compare = useMutation({
    mutationFn: () => api<Comparison>("/sql/advise/compare", { method: "POST", body: JSON.stringify({ original: sql, improved: f.proposed_sql, params }) }),
  });
  const c = compare.data;
  return (
    <section className="flex flex-col gap-1.5 rounded-[10px] border border-line bg-bg/40 p-3 text-[13px]">
      <p className="flex items-center gap-2">
        <span className={cn("rounded px-1.5 py-0.5 text-[10.5px] font-semibold uppercase", TONE[f.severity])}>{f.severity}</span>
        <span className="font-medium text-text">{f.title}</span>
      </p>
      <p className="text-muted"><b className="text-text">Issue:</b> {f.issue}</p>
      <p className="text-muted"><b className="text-text">Why it matters:</b> {f.impact}</p>
      <p className="text-muted"><b className="text-text">Fix:</b> {f.fix}</p>
      {f.proposed_sql && (
        <>
          <pre className="max-h-48 overflow-auto rounded border border-line bg-bg p-2 font-mono text-[12px] text-text">{f.proposed_sql}</pre>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => onOpenSql(f.proposed_sql!)}><FilePlus2 /> Open in a new tab</Button>
            <Button size="sm" variant="outline" onClick={() => compare.mutate()} disabled={compare.isPending}>
              {compare.isPending ? <Loader2 className="animate-spin" /> : <Scale />} Compare with the original
            </Button>
          </div>
        </>
      )}
      {compare.error && <p className="text-[12px] text-accent">{compare.error.message}</p>}
      {c && (
        <div className="flex flex-col gap-1 rounded border border-line bg-surface p-2 text-[12px]">
          <p className="flex items-center gap-2 text-text"><Gauge className="size-3.5" aria-hidden />
            Original {c.median_ms.original} ms · rewrite {c.median_ms.improved} ms (median of {c.runs} runs each)
          </p>
          <p className={cn(c.same_rows === false ? "text-accent" : "text-muted")}>{c.note}</p>
        </div>
      )}
    </section>
  );
}
