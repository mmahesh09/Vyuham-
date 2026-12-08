"use client";

import { Background, Controls, Handle, Position, ReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useMemo, useState } from "react";

import { PageContainer } from "@/components/app/page-container";
import { PageHeader } from "@/components/app/page-header";
import { Panel } from "@/components/app/panel";
import type { Layer } from "@/features/datasets/api";
import { LayerBadge } from "@/features/datasets/layer-badge";
import { useWorkspaceLineage, type WorkspaceLineage } from "@/features/datasets/platform-api";
import { ErrorLine } from "@/features/platform/ui";
import { cn } from "@/lib/utils";

const COL = 290;
const ROW = 78;
const LAYER_ORDER: Record<string, number> = { bronze: 0, silver: 1, gold: 2 };

type ItemData = {
  kind: "dataset" | "dashboard";
  name: string;
  layer?: Layer | null;
  detail?: string;
  dim: boolean;
};
type ItemNode = Node<ItemData, "item">;

const ItemCard = memo(function ItemCard({ data }: NodeProps<ItemNode>) {
  return (
    <div
      className={cn(
        "w-[230px] cursor-pointer rounded-lg border bg-surface px-3 py-2 text-left shadow-sm transition-opacity",
        data.kind === "dashboard" ? "border-primary/40" : "border-line-strong",
        data.dim && "opacity-30",
      )}
    >
      <Handle type="target" position={Position.Left} className="!opacity-0" isConnectable={false} />
      <div className="flex items-center gap-2">
        {data.kind === "dashboard" ? <LayoutDashboard className="size-3.5 shrink-0 text-primary" aria-hidden /> : data.layer && <LayerBadge layer={data.layer} compact />}
        <p className="truncate text-[13px] font-medium text-text">{data.name}</p>
      </div>
      <p className="mt-0.5 truncate text-[11px] text-faint">{data.detail}</p>
      <Handle type="source" position={Position.Right} className="!opacity-0" isConnectable={false} />
    </div>
  );
});
const NODE_TYPES = { item: ItemCard };

/** Columns by depth: sources on the left, each derived table one step right of its deepest input, dashboards last. */
function layout(g: WorkspaceLineage) {
  const parents = new Map<string, string[]>();
  for (const e of g.edges) parents.set(e.to, [...(parents.get(e.to) ?? []), e.from]);
  const depth = new Map<string, number>();
  const visit = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0; // a cycle shouldn't happen; don't loop on it
    seen.add(id);
    const d = Math.max(-1, ...(parents.get(id) ?? []).map((p) => visit(p, seen))) + 1;
    depth.set(id, d);
    return d;
  };
  g.datasets.forEach((d) => visit(d.id, new Set()));
  const last = Math.max(0, ...g.datasets.map((d) => depth.get(d.id)!)) + 1;

  const columns = new Map<number, { id: string; data: Omit<ItemData, "dim">; sort: string }[]>();
  const put = (col: number, item: { id: string; data: Omit<ItemData, "dim">; sort: string }) => columns.set(col, [...(columns.get(col) ?? []), item]);
  for (const d of g.datasets) {
    put(depth.get(d.id)!, {
      id: d.id,
      data: { kind: "dataset", name: d.name, layer: d.layer, detail: `${d.row_count.toLocaleString()} rows · ${d.source_kind}` },
      sort: `${LAYER_ORDER[d.layer ?? ""] ?? 3}${d.name.toLowerCase()}`,
    });
  }
  for (const d of g.dashboards) put(last, { id: d.id, data: { kind: "dashboard", name: d.name, detail: "Dashboard" }, sort: d.name.toLowerCase() });

  const placed: { id: string; data: Omit<ItemData, "dim">; x: number; y: number }[] = [];
  for (const [col, items] of columns) {
    items.sort((a, b) => a.sort.localeCompare(b.sort)).forEach((it, i) => placed.push({ ...it, x: col * COL, y: i * ROW }));
  }
  return placed;
}

/** Everything upstream and downstream of one node, so hovering it lights up its path. */
function connected(edges: WorkspaceLineage["edges"], id: string) {
  const out = new Set([id]);
  const walk = (from: "from" | "to", to: "from" | "to") => {
    const queue = [id];
    while (queue.length) {
      const cur = queue.pop()!;
      for (const e of edges) if (e[from] === cur && !out.has(e[to])) { out.add(e[to]); queue.push(e[to]); }
    }
  };
  walk("from", "to");
  walk("to", "from");
  return out;
}

export function LineageScreen() {
  const lineage = useWorkspaceLineage();
  const router = useRouter();
  const [hover, setHover] = useState<string | null>(null);
  const g = lineage.data;

  const placed = useMemo(() => (g ? layout(g) : []), [g]);
  const lit = useMemo(() => (g && hover ? connected(g.edges, hover) : null), [g, hover]);

  const nodes: ItemNode[] = useMemo(
    () => placed.map((p) => ({ id: p.id, type: "item", position: { x: p.x, y: p.y }, data: { ...p.data, dim: !!lit && !lit.has(p.id) }, draggable: false })),
    [placed, lit],
  );
  const edges: Edge[] = useMemo(
    () => (g?.edges ?? []).map((e) => {
      const on = !!lit && lit.has(e.from) && lit.has(e.to);
      return {
        id: `${e.from}-${e.to}`,
        source: e.from,
        target: e.to,
        animated: on,
        style: {
          stroke: on ? "var(--color-primary)" : "var(--color-line-strong)",
          strokeWidth: on ? 2 : 1.25,
          strokeDasharray: e.via === "chart" ? "4 4" : undefined,
          opacity: lit && !on ? 0.25 : 1,
        },
      };
    }),
    [g, lit],
  );

  return (
    <PageContainer width="wide">
      <PageHeader
        title="Lineage"
        description="How your data flows: where each table comes from, what is built on it, and which dashboards use it. Hover a box to follow its path; click it to open it."
      />
      {lineage.isPending ? <p className="text-sm text-faint">Loading…</p> : lineage.error ? <ErrorLine error={lineage.error} /> : !g?.datasets.length ? (
        <Panel>
          <p className="text-[13px] text-muted">
            Nothing to show yet. <Link href="/data" className="text-highlight hover:underline">Add a dataset</Link>, then build tables and dashboards on it to see how they connect.
          </p>
        </Panel>
      ) : (
        <div className="h-[70vh] min-h-[420px] overflow-hidden rounded-lg border border-line bg-surface-2/40">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
            minZoom={0.2}
            nodesConnectable={false}
            elementsSelectable={false}
            proOptions={{ hideAttribution: true }}
            onNodeMouseEnter={(_, n) => setHover(n.id)}
            onNodeMouseLeave={() => setHover(null)}
            onNodeClick={(_, n) => router.push(n.data.kind === "dashboard" ? `/dashboards/${n.id}` : `/data/${n.id}`)}
          >
            <Background gap={20} size={1} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      )}
    </PageContainer>
  );
}
