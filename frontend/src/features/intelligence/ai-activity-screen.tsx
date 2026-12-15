"use client";

import { format, parseISO } from "date-fns";
import { Sparkle } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";

import { DataTable, type Column } from "@/components/app/data-table";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Status, type StatusTone } from "@/components/app/status";
import { formatNumber } from "@/features/charts/build-option";
import { formatMs, useAiActions, type AiActionRecord } from "@/features/platform/api";
import { useMembers } from "@/features/profile/api";

/** backend/app/models.py AiAction.kind, in words. */
const KIND: Record<string, string> = {
  ask: "Ask a question",
  sql_write: "Write SQL",
  sql_explain: "Explain SQL",
  sql_fix: "Fix SQL",
  sql_optimize: "Optimize SQL",
  sql_python: "SQL to Python",
  pipeline_plan: "Draft a pipeline",
  pipeline_debug: "Debug a pipeline",
};

const STATUS: Record<string, { tone: StatusTone; label: string }> = {
  ok: { tone: "success", label: "Done" },
  pending: { tone: "running", label: "Running" },
  error: { tone: "failed", label: "Failed" },
  refused: { tone: "warning", label: "Refused" },
};

const OUTCOME: Record<string, string> = {
  proposed: "Proposed",
  applied: "Applied",
  approved: "Approved",
  executed: "Run",
  rejected: "Rejected",
};

/** Where the action's object lives, when it has one. */
const refHref = (a: AiActionRecord) =>
  a.ref_id && a.ref_kind === "pipeline" ? `/pipelines/${a.ref_id}` : a.ref_id && a.ref_kind === "dynamic_table" ? `/dynamic-tables/${a.ref_id}` : undefined;

type Row = AiActionRecord & { who: string };

const COLUMNS: Column<Row>[] = [
  {
    id: "kind",
    header: "Request",
    cell: (a) => {
      const label = KIND[a.kind] ?? a.kind;
      const to = refHref(a);
      return to ? (
        <Link href={to} className="font-medium hover:underline">
          {label}
        </Link>
      ) : (
        <span className="font-medium">{label}</span>
      );
    },
    sortValue: (a) => KIND[a.kind] ?? a.kind,
  },
  {
    id: "status",
    header: "Status",
    width: "w-28",
    cell: (a) => {
      const s = STATUS[a.status] ?? { tone: "idle" as const, label: a.status };
      return <Status tone={s.tone} label={s.label} />;
    },
  },
  { id: "outcome", header: "Outcome", width: "w-28", hideBelow: "sm", cell: (a) => <span className="text-muted">{a.outcome ? (OUTCOME[a.outcome] ?? a.outcome) : "–"}</span> },
  { id: "who", header: "By", width: "w-40", hideBelow: "md", cell: (a) => <span className="text-muted">{a.who}</span>, sortValue: (a) => a.who },
  {
    id: "tokens",
    header: "Tokens",
    width: "w-28",
    align: "right",
    mono: true,
    hideBelow: "lg",
    cell: (a) => (a.input_tokens == null && a.output_tokens == null ? "–" : formatNumber((a.input_tokens ?? 0) + (a.output_tokens ?? 0))),
    sortValue: (a) => (a.input_tokens ?? 0) + (a.output_tokens ?? 0),
  },
  { id: "time", header: "Took", width: "w-24", align: "right", mono: true, hideBelow: "lg", cell: (a) => formatMs(a.duration_ms), sortValue: (a) => a.duration_ms },
  {
    id: "at",
    header: "When",
    width: "w-40",
    align: "right",
    cell: (a) => <span className="text-faint">{format(parseISO(a.created_at), "d MMM, HH:mm")}</span>,
    sortValue: (a) => -Date.parse(a.created_at),
  },
];

/** Every AI request in the workspace: what was asked of it, by whom, and whether people kept what it proposed. */
export function AiActivityScreen() {
  const actions = useAiActions();
  const { data: members } = useMembers();

  const rows = useMemo(() => {
    if (!actions.data) return undefined;
    const names = new Map((members ?? []).map((m) => [m.id, m.name]));
    return actions.data.map((a) => ({ ...a, who: a.user_id ? (names.get(a.user_id) ?? "Former member") : "Automatic" }));
  }, [actions.data, members]);

  return (
    <>
      <PageHeader
        title="AI activity"
        description="Every request made to the AI in this workspace, newest first. The prompt isn't stored; what the AI proposed and whether it was kept is."
      />
      <DataTable
        caption="AI activity"
        columns={COLUMNS}
        rows={rows}
        loading={actions.isPending}
        error={actions.isError ? actions.error.message : undefined}
        rowKey={(a) => a.id}
        empty={
          <EmptyState
            compact
            icon={<Sparkle aria-hidden />}
            title="No AI requests yet"
            description="Questions asked on Ask, AI help in the SQL Workbench and pipelines drafted by the AI Data Engineer show up here."
          />
        }
      />
    </>
  );
}
