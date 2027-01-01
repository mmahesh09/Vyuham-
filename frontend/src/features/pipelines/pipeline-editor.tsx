"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Lightbulb, Loader2, Rocket, Save, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import posthog from "@/lib/analytics";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useDatasets } from "@/features/datasets/api";
import {
  checkGraph, errorText, previewStep, useOptimize, usePipeline, usePipelineAction, useSavePipeline, useStepTypes,
  type PGraph, type PNode, type Pipeline, type PipelineRun, type Preview, type RetryPolicy, type StepConfig,
} from "@/features/platform/api";
import { Chip, ErrorLine, SectionTitle } from "@/features/platform/ui";

import { CATALOG, dataInputs, inputProblems, slug, typeOf } from "./graph";
import { PipelineCanvas } from "./pipeline-canvas";
import { RunAfterField } from "./run-after-field";
import { RunsPanel } from "./runs-panel";
import { DAYS, localZone } from "./schedule";
import { EveryField, RetryField, SchedulePreviewLine } from "./schedule-fields";
import { StepInspector } from "./step-forms";
import { useHistory } from "./use-history";
import { VersionsPanel } from "./versions-panel";

type Props = {
  pipelineId?: string;
  /** An AI draft that hasn't been saved yet. */
  draft?: { name: string; graph: PGraph; schedule: Pipeline["schedule"]; hour: number; actionId?: string | null };
};

type Settings = {
  name: string; schedule: Pipeline["schedule"]; hour: number; weekday: number; timezone: string; enabled: boolean;
  /** For "interval" and "cron"; kept while switching kinds so nothing typed is lost. */
  intervalMinutes: number; cron: string;
  notify: boolean; notifySuccess: boolean; retry: RetryPolicy | null;
};
const DEFAULT_CRON = "0 9 * * 1-5";

/** Saved form: every step has a type and (except start/write) a name other steps can read it by. */
function normalize(g: PGraph): PGraph {
  return {
    nodes: g.nodes.map((n) => {
      const config: StepConfig = { ...(n.data.config ?? {}), type: typeOf(n) };
      if (!["schedule", "destination"].includes(config.type!) && !config.name) config.name = slug(n.data.label);
      return { id: n.id, type: "blueprint", position: n.position ?? { x: 0, y: 0 }, data: { ...n.data, config } };
    }),
    edges: g.edges.map((e) => ({ id: e.id ?? `e-${e.source}-${e.target}`, source: e.source, target: e.target, ...(e.sourceHandle && e.sourceHandle !== "main" ? { sourceHandle: e.sourceHandle } : {}) })),
  };
}

const keyOf = (g: PGraph, s: Settings) => JSON.stringify([normalize(g), s]);

export function PipelineEditor({ pipelineId, draft }: Props) {
  const router = useRouter();
  const pipeline = usePipeline(pipelineId ?? "");
  const p = pipelineId ? pipeline.data : undefined;
  const datasets = useDatasets();
  const catalog = useStepTypes().data ?? CATALOG;
  const history = useHistory<PGraph>({ nodes: [], edges: [] });
  const graph = history.value;
  const [settings, setSettings] = useState<Settings>({
    name: draft?.name ?? "", schedule: draft?.schedule ?? "manual", hour: draft?.hour ?? 6, weekday: 0, timezone: "UTC", enabled: true,
    intervalMinutes: 60, cron: DEFAULT_CRON, notify: true, notifySuccess: false, retry: null,
  });
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [aiActionId, setAiActionId] = useState<string | null>(draft?.actionId ?? null);
  const [check, setCheck] = useState<{ problems: string[]; steps: Record<string, string> } | null>(null);
  const [preview, setPreview] = useState<{ node: string; data?: Preview; error?: string; loading: boolean } | null>(null);
  const [shownRun, setShownRun] = useState<PipelineRun | null>(null);
  const save = useSavePipeline(pipelineId);
  const actions = usePipelineAction(pipelineId ?? "");

  // Load the saved (or drafted) pipeline once per document.
  useEffect(() => {
    const source = p ?? (draft ? { id: "draft", graph: draft.graph } : undefined);
    if (!source || loadedFor === source.id) return;
    setLoadedFor(source.id);
    const g = normalize(source.graph);
    history.reset(g);
    const s: Settings = p
      ? { name: p.name, schedule: p.schedule, hour: p.hour, weekday: p.weekday, timezone: p.timezone, enabled: p.enabled, intervalMinutes: p.interval_minutes ?? 60,
          cron: p.cron ?? DEFAULT_CRON, notify: p.notify_on_failure, notifySuccess: p.notify_on_success, retry: p.retry_policy ?? null }
      : { ...settings, timezone: localZone() }; // a new pipeline runs on the creator's clock
    setSettings(s);
    setSavedKey(p ? keyOf(g, s) : null);
  }, [draft, loadedFor, p, history, settings]);

  const dirty = savedKey !== keyOf(graph, settings);
  const sel = selected.length === 1 ? graph.nodes.find((n) => n.id === selected[0]) : undefined;
  const setGraph = (g: PGraph, record = true) => history.set(g, record);
  const patchNode = (id: string, patch: (n: PNode) => PNode) => setGraph({ ...graph, nodes: graph.nodes.map((n) => (n.id === id ? patch(n) : n)) });
  const setCfg = (patch: Partial<StepConfig>) => sel && patchNode(sel.id, (n) => ({ ...n, data: { ...n.data, config: { ...n.data.config, ...patch } } }));
  const upstream = sel
    ? dataInputs(graph, sel.id).map((e) => {
      const n = graph.nodes.find((x) => x.id === e.source)!;
      const name = (n.data.config?.name ?? "") + (e.sourceHandle === "else" ? "__else" : "");
      return { id: n.id, name, label: n.data.label + (e.sourceHandle === "else" ? " (else)" : "") };
    })
    : [];
  const inputCols = useInputColumns(graph, upstream.map((u) => u.id));

  const problems = useMemo(() => ({ ...inputProblems(graph, catalog), ...(check?.steps ?? {}) }), [graph, catalog, check]);
  const statuses = shownRun?.steps;

  const body = (publish: boolean) => ({
    name: settings.name.trim() || "Untitled pipeline", graph: normalize(graph), schedule: settings.schedule, hour: settings.hour, weekday: settings.weekday,
    timezone: settings.timezone, interval_minutes: settings.schedule === "interval" ? settings.intervalMinutes : null,
    cron: settings.schedule === "cron" ? settings.cron : null, enabled: settings.enabled, notify_on_failure: settings.notify, notify_on_success: settings.notifySuccess, retry_policy: settings.retry, ai_action_id: aiActionId, publish,
  });
  const doSave = (publish: boolean) =>
    save.mutate(body(publish), {
      onSuccess: (saved) => {
        if (publish && process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) {
          posthog.capture("pipeline_published", { schedule: settings.schedule, step_count: graph.nodes.length, ai_draft: Boolean(aiActionId) });
        }
        setAiActionId(null);
        setSavedKey(keyOf(graph, settings));
        if (!pipelineId) router.push(`/pipelines/${saved.id}`);
      },
    });
  const doCheck = async () => setCheck(await checkGraph(normalize(graph)).catch((e) => ({ problems: [errorText(e)], steps: {} })));
  const doPreview = async (nodeId: string) => {
    setPreview({ node: nodeId, loading: true });
    try {
      setPreview({ node: nodeId, data: await previewStep(normalize(graph), nodeId), loading: false });
    } catch (e) {
      setPreview({ node: nodeId, error: errorText(e), loading: false });
    }
  };
  const applyGraph = (g: PGraph, actionId: string) => {
    setGraph(normalize(g)); // undoable, like any edit
    setAiActionId(actionId);
  };

  if (pipelineId && pipeline.isPending) return <p className="text-sm text-faint">Loading pipeline…</p>;
  if (pipelineId && pipeline.error) return <ErrorLine error={pipeline.error} />;
  if (!loadedFor) return <p className="text-sm text-faint">Preparing the canvas…</p>;

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[12px] text-faint">
          Pipeline name
          <Input value={settings.name} onChange={(e) => set("name", e.target.value)} placeholder="Daily revenue by region" maxLength={200} />
        </label>
        <label className="flex flex-col gap-1 text-[12px] text-faint">
          Runs
          <NativeSelect value={settings.schedule} onChange={(e) => set("schedule", e.target.value as Pipeline["schedule"])}>
            <option value="manual">When I start it</option><option value="hourly">Every hour</option><option value="daily">Every day</option><option value="weekly">Every week</option>
            <option value="interval">Every… (minutes or hours)</option><option value="cron">Custom (cron)</option>
          </NativeSelect>
        </label>
        {settings.schedule === "interval" && <EveryField minutes={settings.intervalMinutes} onChange={(m) => set("intervalMinutes", m)} />}
        {settings.schedule === "cron" && (
          <label className="flex w-[180px] flex-col gap-1 text-[12px] text-faint">
            Cron (minute hour day month weekday)
            <Input value={settings.cron} onChange={(e) => set("cron", e.target.value)} placeholder={DEFAULT_CRON} maxLength={100}
              className="font-mono" spellCheck={false} aria-describedby="schedule-preview" />
          </label>
        )}
        {settings.schedule === "weekly" && (
          <label className="flex flex-col gap-1 text-[12px] text-faint">
            On
            <NativeSelect value={settings.weekday} onChange={(e) => set("weekday", Number(e.target.value))}>
              {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </NativeSelect>
          </label>
        )}
        {(settings.schedule === "daily" || settings.schedule === "weekly") && (
          <label className="flex flex-col gap-1 text-[12px] text-faint">
            At
            <NativeSelect value={settings.hour} onChange={(e) => set("hour", Number(e.target.value))}>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
            </NativeSelect>
          </label>
        )}
        {settings.schedule !== "manual" && (
          <label className="flex w-[180px] flex-col gap-1 text-[12px] text-faint">
            Time zone
            <Input value={settings.timezone} onChange={(e) => set("timezone", e.target.value)} placeholder="Asia/Kolkata" maxLength={64} />
          </label>
        )}
        {settings.schedule !== "manual" && <SchedulePreviewLine settings={settings} />}
        <RetryField value={settings.retry} onChange={(v) => set("retry", v)} />
        <div className="flex flex-col gap-1 self-center text-[12px] text-muted">
          {settings.schedule !== "manual" && (
            <label className="flex items-center gap-2" title="Off keeps the schedule's settings but starts no runs. You can still run it yourself.">
              <input type="checkbox" checked={settings.enabled} onChange={(e) => set("enabled", e.target.checked)} className="size-4 accent-[var(--primary)]" /> Schedule is on
            </label>
          )}
          <label className="flex items-center gap-2" title="Tells the workspace in the app and emails whoever made the pipeline.">
            <input type="checkbox" checked={settings.notify} onChange={(e) => set("notify", e.target.checked)} className="size-4 accent-[var(--primary)]" /> Notify on failure
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.notifySuccess} onChange={(e) => set("notifySuccess", e.target.checked)} className="size-4 accent-[var(--primary)]" /> Notify on success
          </label>
        </div>
        {p && <RunAfterField pipeline={p} />}
        <div className="flex flex-wrap items-center gap-2">
          {pipelineId && <Chip tone={dirty ? "warn" : "success"}>{dirty ? "Unsaved changes" : "Saved"}</Chip>}
          <Button variant="outline" size="sm" onClick={doCheck}><CheckCircle2 /> Check</Button>
          {pipelineId && (
            <Button variant="outline" size="sm" onClick={() => doSave(false)} disabled={save.isPending || !dirty} title="Save without changing what runs">
              <Save /> Save draft
            </Button>
          )}
          <Button size="sm" onClick={() => doSave(true)} disabled={save.isPending} title="Save, and make this the version schedules and runs use">
            {save.isPending ? <Loader2 className="animate-spin" /> : <Rocket />} {pipelineId ? "Save and publish" : "Create pipeline"}
          </Button>
        </div>
      </div>
      <ErrorLine error={save.error} />
      {aiActionId && (
        <p className="flex items-start gap-2 rounded-lg border border-line bg-surface p-3 text-[13px] text-muted">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-highlight" />
          These steps were written by the AI. Saving keeps them as a draft that someone must approve before it can run.
        </p>
      )}
      {p?.needs_approval && <ApprovalBar pipeline={p} onApprove={() => actions.approve.mutate()} pending={actions.approve.isPending} error={actions.approve.error} />}
      {(check || (p?.problems.length ?? 0) > 0) && <Problems check={check} saved={p?.problems ?? []} nodes={graph.nodes} />}

      <PipelineCanvas
        graph={graph}
        onChange={setGraph}
        selected={selected}
        onSelect={setSelected}
        statuses={statuses}
        problems={problems}
        catalog={catalog}
        datasets={datasets.data ?? []}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={history.undo}
        onRedo={history.redo}
      />
      {shownRun && (
        <p className="-mt-3 flex items-center gap-2 text-[12px] text-faint">
          Showing the results of the run selected below on the canvas.
          <button type="button" className="text-highlight hover:underline" onClick={() => setShownRun(null)}>Hide</button>
        </p>
      )}

      {sel ? (
        <StepInspector
          node={sel}
          datasets={datasets.data ?? []}
          upstream={upstream}
          columns={inputCols[upstream[0]?.id ?? ""] ?? sourceColumns(sel, datasets.data ?? [])}
          inputColumns={inputCols}
          problem={problems[sel.id]}
          onChange={setCfg}
          onRename={(label) => patchNode(sel.id, (n) => ({ ...n, data: { ...n.data, label } }))}
          onPreview={() => doPreview(sel.id)}
          preview={preview?.node === sel.id ? preview : null}
        />
      ) : (
        <p className="text-[13px] text-faint">{selected.length > 1 ? `${selected.length} steps selected.` : "Select a step on the canvas to configure it."}</p>
      )}

      {pipelineId && p && <VersionsPanel pipeline={p} dirty={dirty} />}
      {pipelineId && p && (
        <RunsPanel pipeline={p} nodes={graph.nodes} selected={sel?.id ?? null} onApplyFix={applyGraph} onShowRun={setShownRun} />
      )}
      {pipelineId && p && <OptimizePanel id={p.id} />}
      {pipelineId && p && (
        <div>
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => {
            if (confirm(`Delete “${p.name}” and its run history? Tables it wrote are kept.`)) actions.remove.mutate(undefined, { onSuccess: () => router.push("/pipelines") });
          }}>
            <Trash2 /> Delete pipeline
          </Button>
        </div>
      )}
    </div>
  );
}

function sourceColumns(n: PNode, datasets: { id: string; columns: { name: string }[] }[]): string[] {
  const d = datasets.find((x) => x.id === n.data.config?.dataset_id);
  return d ? d.columns.map((c) => c.name) : [];
}

/** Real column names of the given steps' outputs, from a preview of each (cached per definition). */
function useInputColumns(graph: PGraph, ids: string[]): Record<string, string[]> {
  const key = JSON.stringify([ids, graph.nodes.map((n) => [n.id, n.data.config]), graph.edges.map((e) => [e.source, e.target, e.sourceHandle])]);
  const q = useQuery({
    queryKey: ["pipeline-input-columns", key],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const g = normalize(graph);
      const out: Record<string, string[]> = {};
      for (const id of ids) {
        try {
          out[id] = (await previewStep(g, id)).columns;
        } catch {
          out[id] = []; // an input that can't be computed yet: its own problem shows on the canvas
        }
      }
      return out;
    },
  });
  return q.data ?? {};
}

function ApprovalBar({ pipeline, onApprove, pending, error }: { pipeline: Pipeline; onApprove: () => void; pending: boolean; error: unknown }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-yellow-500/40 bg-yellow-500/5 p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-text"><ShieldCheck className="size-4 text-yellow-600" /> Waiting for approval</p>
      <p className="text-[13px] text-muted">
        The AI generated or changed these steps. Review each step (use Preview to see its rows), then approve. Until then “{pipeline.name}” can’t run, manually or on its schedule.
      </p>
      <div><Button size="sm" onClick={onApprove} disabled={pending || pipeline.problems.length > 0}>{pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Approve steps</Button></div>
      {pipeline.problems.length > 0 && <p className="text-[12px] text-faint">Fix the problems listed above first.</p>}
      <ErrorLine error={error} />
    </div>
  );
}

function Problems({ check, saved, nodes }: { check: { problems: string[]; steps: Record<string, string> } | null; saved: string[]; nodes: PNode[] }) {
  const problems = check ? check.problems : saved;
  const steps = check ? Object.entries(check.steps) : [];
  if (check && !problems.length && !steps.length)
    return <p className="flex items-center gap-2 text-[13px] text-success"><CheckCircle2 className="size-4" /> Every step checks out against the real tables.</p>;
  if (!problems.length && !steps.length) return null;
  return (
    <div className="rounded-xl border border-accent/30 bg-accent/5 p-4">
      <p className="mb-2 flex items-center gap-2 text-sm font-medium text-text"><AlertTriangle className="size-4 text-accent" /> {check ? "Check found problems" : "This pipeline can't run yet"}</p>
      <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
        {problems.map((x) => <li key={x}>{x}</li>)}
        {steps.map(([id, msg]) => <li key={id}><b className="text-text">{nodes.find((n) => n.id === id)?.data.label ?? id}:</b> {msg}</li>)}
      </ul>
    </div>
  );
}

function OptimizePanel({ id }: { id: string }) {
  const [on, setOn] = useState(false);
  const q = useOptimize(id, on);
  return (
    <section className="flex flex-col gap-3" aria-label="Optimization">
      <SectionTitle action={<Button variant="outline" size="sm" onClick={() => (on ? q.refetch() : setOn(true))}><Lightbulb /> {on ? "Re-check" : "Find improvements"}</Button>}>Optimization</SectionTitle>
      {!on && <p className="text-[13px] text-faint">Looks for unnecessary steps, joins without conditions, repeated scans of the same dataset, full rewrites that could be incremental, and pipelines that duplicate each other.</p>}
      {q.isFetching && <p className="text-[13px] text-faint">Checking…</p>}
      <ErrorLine error={q.error} />
      {q.data && (q.data.suggestions.length === 0 ? <p className="text-[13px] text-muted">Nothing to improve was found.</p> : (
        <ul className="flex flex-col gap-2">
          {q.data.suggestions.map((s, i) => (
            <li key={i} className="rounded-lg border border-line bg-surface p-3 text-[13px]">
              <p className="flex items-center gap-2 font-medium text-text"><Chip tone={s.severity === "high" ? "failed" : s.severity === "medium" ? "warn" : "pending"}>{s.severity}</Chip>{s.title}</p>
              <p className="mt-1 text-muted">{s.detail}</p>
            </li>
          ))}
        </ul>
      ))}
    </section>
  );
}
