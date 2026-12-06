"use client";

import {
  Background, Controls, Handle, MiniMap, Panel, Position, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow,
  type Connection, type Edge, type Node, type NodeChange, type NodeProps, type OnSelectionChangeParams,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowDownUp, CircleAlert, CircleCheck, CircleSlash, Combine, Database, Filter, GitBranch, GitMerge, Keyboard, Layers, Loader2,
  PenLine, Play, Redo2, Search, ShieldCheck, Sigma, Split, SquareFunction, Type, Undo2, Upload, Wand2, Workflow,
  type LucideIcon,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { Dataset } from "@/features/datasets/api";
import type { PEdge, PGraph, PNode, StepRun, StepType } from "@/features/platform/api";
import { cn } from "@/lib/utils";

import {
  CATALOG, DESCRIPTIONS, GROUPS, autoLayout, canConnect, defaultConfig, duplicate, newId, search, typeOf, uniqueName, type StepInfo,
} from "./graph";

const ICONS: Record<StepType, LucideIcon> = {
  schedule: Play, source: Database, sql: SquareFunction, dedupe: Layers, validate: ShieldCheck, destination: Upload, filter: Filter,
  join: GitMerge, union: Combine, aggregate: Sigma, sort: ArrowDownUp, rename: PenLine, cast: Type, calculated: Wand2, branch: Split,
};
const DRAG_TYPE = "application/vyuham-step";

type StepData = {
  node: PNode;
  info: StepInfo;
  status?: StepRun;
  problem?: string;
  match?: boolean;
};
type StepNodeType = Node<StepData, "step">;

const STATUS_TONE: Record<string, string> = {
  success: "text-success", failed: "text-accent", running: "text-highlight", cancelled: "text-faint", skipped: "text-faint", not_run: "text-faint",
};

function StatusBadge({ s }: { s: StepRun }) {
  const Icon = s.status === "success" ? CircleCheck : s.status === "failed" ? CircleAlert : s.status === "running" ? Loader2 : CircleSlash;
  const text =
    s.status === "success" ? `${(s.rows ?? 0).toLocaleString()} rows${s.reused ? " · reused" : ""}`
      : s.status === "failed" ? "Failed" : s.status === "running" ? "Running" : s.status === "not_run" ? "Not run" : s.status === "cancelled" ? "Cancelled" : s.status;
  return (
    <span className={cn("flex items-center gap-1 text-[11px]", STATUS_TONE[s.status] ?? "text-faint")}>
      <Icon className={cn("size-3", s.status === "running" && "animate-spin")} aria-hidden /> {text}
    </span>
  );
}

const StepNode = memo(function StepNode({ data, selected }: NodeProps<StepNodeType>) {
  const { node, info, status, problem, match } = data;
  const type = typeOf(node);
  const Icon = ICONS[type] ?? Workflow;
  const takesInput = info.inputs[1] !== 0;
  return (
    <div
      className={cn(
        "w-[220px] rounded-lg border bg-surface text-left shadow-sm transition-colors",
        selected ? "border-primary ring-2 ring-primary/30" : problem ? "border-accent/60" : "border-line-strong",
        match && "ring-2 ring-highlight/60",
      )}
    >
      {takesInput && <Handle type="target" position={Position.Left} className="!size-2.5 !border-line-strong !bg-surface-2" aria-label={`Input of ${node.data.label}`} />}
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Icon className="size-4 shrink-0 text-highlight" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-text">{node.data.label}</p>
          <p className="truncate text-[11px] text-faint">{info.label}{node.data.config?.name ? ` · ${node.data.config.name}` : ""}</p>
        </div>
        {problem && <CircleAlert className="size-4 shrink-0 text-accent" aria-label={problem}><title>{problem}</title></CircleAlert>}
      </div>
      <div className="flex min-h-7 items-center justify-between gap-2 px-3 py-1.5">
        {status && status.status !== "pending" ? <StatusBadge s={status} /> : <span className="truncate text-[11px] text-faint">{problem ?? DESCRIPTIONS[type]}</span>}
        {status?.duration_ms != null && status.status !== "pending" && <span className="text-[11px] tabular-nums text-faint">{status.duration_ms < 1000 ? `${status.duration_ms} ms` : `${(status.duration_ms / 1000).toFixed(1)} s`}</span>}
      </div>
      {info.outputs.length === 1 && <Handle type="source" position={Position.Right} id="main" className="!size-2.5 !border-line-strong !bg-surface-2" aria-label={`Output of ${node.data.label}`} />}
      {info.outputs.length === 2 && (
        <>
          <Handle type="source" position={Position.Right} id="main" style={{ top: "38%" }} className="!size-2.5 !border-success !bg-surface-2" aria-label="Rows that match" />
          <Handle type="source" position={Position.Right} id="else" style={{ top: "78%" }} className="!size-2.5 !border-accent !bg-surface-2" aria-label="Rows that don't match" />
          <span className="pointer-events-none absolute -right-11 top-[30%] text-[10px] text-success">match</span>
          <span className="pointer-events-none absolute -right-8 top-[70%] text-[10px] text-accent">else</span>
        </>
      )}
    </div>
  );
});
const nodeTypes = { step: StepNode };

export type CanvasProps = {
  graph: PGraph;
  /** `record` = add to undo history (false while dragging). */
  onChange: (g: PGraph, record: boolean) => void;
  selected: string[];
  onSelect: (ids: string[]) => void;
  statuses?: Record<string, StepRun>;
  problems?: Record<string, string>;
  catalog?: Record<StepType, StepInfo>;
  datasets: Dataset[];
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  readOnly?: boolean;
};

export function PipelineCanvas(props: CanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  );
}

function Canvas({ graph, onChange, selected, onSelect, statuses, problems, catalog = CATALOG, datasets, canUndo, canRedo, onUndo, onRedo, readOnly }: CanvasProps) {
  const flow = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const clipboard = useRef<{ nodes: PNode[]; edges: PEdge[] } | null>(null);
  const [query, setQuery] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [selectedEdges, setSelectedEdges] = useState<string[]>([]);
  const searchBox = useRef<HTMLInputElement>(null);
  const matches = useMemo(() => new Set(search(graph, query).map((n) => n.id)), [graph, query]);
  const sel = useMemo(() => new Set(selected), [selected]);

  const nodes: StepNodeType[] = useMemo(
    () => graph.nodes.map((n) => ({
      id: n.id, type: "step", position: n.position ?? { x: 0, y: 0 }, selected: sel.has(n.id),
      data: { node: n, info: catalog[typeOf(n)] ?? CATALOG.sql, status: statuses?.[n.id], problem: problems?.[n.id], match: matches.has(n.id) },
      ariaLabel: `${n.data.label}, ${(catalog[typeOf(n)] ?? CATALOG.sql).label}${problems?.[n.id] ? `. Problem: ${problems[n.id]}` : ""}`,
    })),
    [graph.nodes, sel, catalog, statuses, problems, matches],
  );
  const edges: Edge[] = useMemo(
    () => graph.edges.map((e) => ({
      id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? "main", type: "smoothstep",
      label: e.sourceHandle === "else" ? "else" : undefined, animated: statuses?.[e.source]?.status === "running", selected: selectedEdges.includes(e.id),
      className: e.sourceHandle === "else" ? "[&_path]:!stroke-accent" : undefined,
    })),
    [graph.edges, statuses, selectedEdges],
  );

  // React Flow re-runs the selection listener whenever its identity changes, passing the selection it holds,
  // which lags ours by a render. An inline handler therefore bounced the two selections off each other until
  // React gave up ("Maximum update depth exceeded"). Keep it stable and compare with the latest values.
  const chosen = useRef({ nodes: selected, edges: selectedEdges });
  useEffect(() => {
    chosen.current = { nodes: selected, edges: selectedEdges };
  }, [selected, selectedEdges]);
  const onSelectionChange = useCallback(({ nodes: ns, edges: es }: OnSelectionChangeParams) => {
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
    const ids = ns.map((n) => n.id);
    const eids = es.map((x) => x.id);
    if (!same(ids, chosen.current.nodes)) onSelect(ids);
    if (!same(eids, chosen.current.edges)) setSelectedEdges(eids);
  }, [onSelect]);

  const onNodesChange = useCallback((changes: NodeChange<StepNodeType>[]) => {
    const moves = changes.filter((c) => c.type === "position");
    if (!moves.length) return;
    const next = applyNodeChanges(moves, nodes);
    const pos = new Map(next.map((n) => [n.id, n.position]));
    const dragging = moves.some((c) => c.type === "position" && c.dragging);
    onChange({ ...graph, nodes: graph.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })) }, !dragging);
  }, [graph, nodes, onChange]);

  const isValidConnection = useCallback((c: Connection | Edge) => {
    const check = canConnect(graph, { source: c.source, target: c.target, sourceHandle: c.sourceHandle }, catalog);
    setHint(check.ok ? null : check.reason);
    return check.ok;
  }, [graph, catalog]);

  const onConnect = useCallback((c: Connection) => {
    const check = canConnect(graph, { source: c.source, target: c.target, sourceHandle: c.sourceHandle }, catalog);
    if (!check.ok) return setHint(check.reason);
    const handle = c.sourceHandle && c.sourceHandle !== "main" ? c.sourceHandle : undefined;
    onChange({ ...graph, edges: [...graph.edges, { id: `e-${c.source}-${c.target}-${handle ?? "main"}`, source: c.source, target: c.target, ...(handle ? { sourceHandle: handle } : {}) }] }, true);
  }, [graph, catalog, onChange]);

  const remove = useCallback((nodeIds: string[], edgeIds: string[] = []) => {
    if (!nodeIds.length && !edgeIds.length) return;
    const gone = new Set(nodeIds), lost = new Set(edgeIds);
    onChange({ nodes: graph.nodes.filter((n) => !gone.has(n.id)), edges: graph.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target) && !lost.has(e.id)) }, true);
    onSelect([]);
  }, [graph, onChange, onSelect]);

  const add = useCallback((type: StepType, at?: { x: number; y: number }, dataset?: Dataset) => {
    const center = at ?? flow.screenToFlowPosition({ x: (wrapper.current?.getBoundingClientRect().left ?? 0) + 260, y: (wrapper.current?.getBoundingClientRect().top ?? 0) + 160 });
    const label = dataset ? `Read ${dataset.name}`.slice(0, 60) : CATALOG[type].label;
    const config = { ...defaultConfig(type), ...(dataset ? { dataset_id: dataset.id } : {}) };
    if (type !== "schedule" && type !== "destination") config.name = uniqueName(dataset ? `raw_${dataset.name}` : label, graph.nodes);
    const node: PNode = { id: newId(), type: "blueprint", position: center, data: { label, detail: DESCRIPTIONS[type], kind: "agent", config } };
    onChange({ ...graph, nodes: [...graph.nodes, node] }, true);
    onSelect([node.id]);
  }, [flow, graph, onChange, onSelect]);

  const onDrop = useCallback((e: DragEvent) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    if (!raw) return;
    const { type, datasetId } = JSON.parse(raw) as { type: StepType; datasetId?: string };
    add(type, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }), datasets.find((d) => d.id === datasetId));
  }, [add, flow, datasets]);

  const paste = useCallback(() => {
    if (!clipboard.current?.nodes.length) return;
    const copy = duplicate({ nodes: [...graph.nodes, ...clipboard.current.nodes], edges: clipboard.current.edges }, clipboard.current.nodes.map((n) => n.id));
    onChange({ nodes: [...graph.nodes, ...copy.nodes], edges: [...graph.edges, ...copy.edges] }, true);
    onSelect(copy.nodes.map((n) => n.id));
    clipboard.current = { nodes: copy.nodes, edges: copy.edges }; // pasting again cascades instead of stacking
  }, [graph, onChange, onSelect]);

  const onKeyDown = useCallback((e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable=true]")) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (readOnly) return;
    if (mod && key === "z") { e.preventDefault(); (e.shiftKey ? onRedo : onUndo)(); }
    else if (mod && key === "y") { e.preventDefault(); onRedo(); }
    else if (mod && key === "c" && selected.length) {
      e.preventDefault();
      const pick = new Set(selected);
      clipboard.current = { nodes: graph.nodes.filter((n) => pick.has(n.id)), edges: graph.edges.filter((x) => pick.has(x.source) && pick.has(x.target)) };
    }
    else if (mod && key === "v") { e.preventDefault(); paste(); }
    else if (mod && key === "d" && selected.length) {
      e.preventDefault();
      const copy = duplicate(graph, selected);
      onChange({ nodes: [...graph.nodes, ...copy.nodes], edges: [...graph.edges, ...copy.edges] }, true);
      onSelect(copy.nodes.map((n) => n.id));
    }
    else if (mod && key === "a") { e.preventDefault(); onSelect(graph.nodes.map((n) => n.id)); }
    else if ((key === "delete" || key === "backspace") && (selected.length || selectedEdges.length)) { e.preventDefault(); remove(selected, selectedEdges); setSelectedEdges([]); }
    else if (key === "/") { e.preventDefault(); searchBox.current?.focus(); }
    else if (key === "?") { e.preventDefault(); setHelp(true); }
    else if (key === "l" && !mod) { e.preventDefault(); onChange(autoLayout(graph), true); requestAnimationFrame(() => flow.fitView({ padding: 0.15, duration: 200 })); }
    else if (key === "escape") onSelect([]);
  }, [readOnly, onUndo, onRedo, selected, selectedEdges, graph, paste, onChange, onSelect, remove, flow]);

  const focusNode = (id: string) => {
    const n = graph.nodes.find((x) => x.id === id);
    if (!n) return;
    onSelect([id]);
    void flow.setCenter(n.position.x + 110, n.position.y + 40, { zoom: 1.1, duration: 250 });
  };

  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(() => setHint(null), 3500);
    return () => clearTimeout(t);
  }, [hint]);

  return (
    <div className="grid gap-3 lg:grid-cols-[220px_1fr]">
      {!readOnly && <Palette datasets={datasets} onAdd={(t, d) => add(t, undefined, d)} />}
      <div
        ref={wrapper}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; }}
        onDrop={onDrop}
        className="relative h-[560px] overflow-hidden rounded-xl border border-line bg-bg outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        aria-label="Pipeline canvas. Press ? for keyboard shortcuts."
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={readOnly ? undefined : onNodesChange}
          onConnect={readOnly ? undefined : onConnect}
          isValidConnection={isValidConnection}
          onSelectionChange={onSelectionChange}
          onEdgesChange={(changes) => {
            const picked = changes.filter((c) => c.type === "select");
            if (picked.length) setSelectedEdges((cur) => {
              const next = new Set(cur);
              picked.forEach((c) => (c.type === "select" && (c.selected ? next.add(c.id) : next.delete(c.id))));
              return [...next];
            });
          }}
          deleteKeyCode={null}
          selectionKeyCode="Shift"
          multiSelectionKeyCode={["Meta", "Control", "Shift"]}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          minZoom={0.2}
          maxZoom={2}
          fitView
          fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={20} size={1} className="!bg-bg [&_circle]:!fill-line" />
          <Controls showInteractive={false} className="!border-line !bg-surface !shadow-none [&_button]:!border-line [&_button]:!bg-surface [&_button]:!fill-text" />
          <MiniMap
            pannable
            zoomable
            className="!border !border-line !bg-surface"
            maskColor="color-mix(in oklch, var(--bg) 70%, transparent)"
            nodeColor={(n) => {
              const s = (n.data as StepData).status?.status;
              return s === "failed" ? "var(--accent)" : s === "success" ? "var(--success)" : (n.data as StepData).problem ? "var(--warning)" : "var(--line-strong)";
            }}
          />
          <Panel position="top-left" className="flex flex-wrap items-center gap-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-faint" aria-hidden />
              <Input
                ref={searchBox}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && matches.size) focusNode([...matches][0]);
                  if (e.key === "Escape") { setQuery(""); wrapper.current?.focus(); }
                }}
                placeholder="Find a step  /"
                aria-label="Find a step"
                className="h-8 w-48 bg-surface pl-7 text-[13px]"
              />
              {query && (
                <ul className="absolute z-10 mt-1 max-h-56 w-64 overflow-auto rounded-lg border border-line bg-surface p-1 shadow-md">
                  {[...matches].length === 0 && <li className="px-2 py-1.5 text-[12px] text-faint">No step matches.</li>}
                  {graph.nodes.filter((n) => matches.has(n.id)).map((n) => (
                    <li key={n.id}>
                      <button type="button" onClick={() => focusNode(n.id)} className="w-full rounded px-2 py-1.5 text-left text-[13px] hover:bg-surface-2">
                        {n.data.label} <span className="text-faint">· {CATALOG[typeOf(n)]?.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {!readOnly && (
              <>
                <Button size="icon-sm" variant="outline" onClick={onUndo} disabled={!canUndo} aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)"><Undo2 /></Button>
                <Button size="icon-sm" variant="outline" onClick={onRedo} disabled={!canRedo} aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)"><Redo2 /></Button>
                <Button size="sm" variant="outline" onClick={() => { onChange(autoLayout(graph), true); requestAnimationFrame(() => flow.fitView({ padding: 0.15, duration: 200 })); }} title="Tidy the layout (L)">
                  <GitBranch /> Auto-layout
                </Button>
              </>
            )}
            <Button size="icon-sm" variant="outline" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)"><Keyboard /></Button>
          </Panel>
          {selected.length > 1 && (
            <Panel position="bottom-center" className="rounded-lg border border-line bg-surface px-3 py-1.5 text-[12px] text-muted shadow-sm">
              {selected.length} steps selected · Ctrl+C copy · Ctrl+D duplicate · Delete remove
            </Panel>
          )}
          {hint && (
            <Panel position="top-center" role="status" className="rounded-lg border border-accent/40 bg-surface px-3 py-1.5 text-[12px] text-text shadow-sm">
              {hint}
            </Panel>
          )}
          {!graph.nodes.length && (
            <Panel position="top-center" className="mt-24 text-center text-[13px] text-faint">
              Drag a step from the left, or click one to add it.
            </Panel>
          )}
        </ReactFlow>
      </div>
      <Shortcuts open={help} onOpenChange={setHelp} />
    </div>
  );
}

function Palette({ datasets, onAdd }: { datasets: Dataset[]; onAdd: (t: StepType, d?: Dataset) => void }) {
  const [q, setQ] = useState("");
  const drag = (e: DragEvent, type: StepType, datasetId?: string) => {
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ type, datasetId }));
    e.dataTransfer.effectAllowed = "copy";
  };
  const found = datasets.filter((d) => d.name.toLowerCase().includes(q.toLowerCase())).slice(0, 12);
  return (
    <aside className="flex max-h-[560px] flex-col gap-3 overflow-auto rounded-xl border border-line bg-surface p-3" aria-label="Steps you can add">
      {GROUPS.map((g) => (
        <div key={g.label} className="flex flex-col gap-1">
          <p className="px-1 text-[11px] font-medium uppercase tracking-wide text-faint">{g.label}</p>
          {g.types.map((t) => {
            const Icon = ICONS[t];
            return (
              <button
                key={t}
                type="button"
                draggable
                onDragStart={(e) => drag(e, t)}
                onClick={() => onAdd(t)}
                title={DESCRIPTIONS[t]}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-text hover:bg-surface-2"
              >
                <Icon className="size-3.5 shrink-0 text-highlight" aria-hidden /> {CATALOG[t].label}
              </button>
            );
          })}
        </div>
      ))}
      <div className="flex flex-col gap-1 border-t border-line pt-3">
        <p className="px-1 text-[11px] font-medium uppercase tracking-wide text-faint">Datasets</p>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a dataset" aria-label="Find a dataset" className="h-8 text-[13px]" />
        {found.map((d) => (
          <button key={d.id} type="button" draggable onDragStart={(e) => drag(e, "source", d.id)} onClick={() => onAdd("source", d)}
            className="flex items-center gap-2 truncate rounded-md px-2 py-1.5 text-left text-[13px] text-text hover:bg-surface-2" title={`Read ${d.name}`}>
            <Database className="size-3.5 shrink-0 text-faint" aria-hidden /> <span className="truncate">{d.name}</span>
          </button>
        ))}
        {!found.length && <p className="px-1 text-[12px] text-faint">No datasets match.</p>}
      </div>
    </aside>
  );
}

const SHORTCUTS: [string, string][] = [
  ["Drag the background", "Pan"], ["Scroll / pinch", "Zoom"], ["Shift + drag", "Select with a box"], ["Shift or Ctrl + click", "Add to the selection"],
  ["Ctrl + A", "Select every step"], ["Ctrl + C / Ctrl + V", "Copy and paste steps"], ["Ctrl + D", "Duplicate the selection"],
  ["Delete", "Remove the selection"], ["Ctrl + Z", "Undo"], ["Ctrl + Shift + Z / Ctrl + Y", "Redo"], ["L", "Auto-layout"],
  ["/", "Find a step"], ["Esc", "Clear the selection"], ["?", "This list"],
];

function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Canvas shortcuts</DialogTitle></DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[13px]">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="contents">
              <dt><kbd className="rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">{k}</kbd></dt>
              <dd className="text-muted">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[12px] text-faint">On a Mac, use ⌘ instead of Ctrl. Shortcuts work while the canvas has focus.</p>
      </DialogContent>
    </Dialog>
  );
}
