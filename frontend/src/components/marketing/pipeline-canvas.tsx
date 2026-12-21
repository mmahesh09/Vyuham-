"use client";

import { linkVertical } from "d3-shape";
import { Check, Database, Filter, Layers, Pause, Play, ShieldCheck, Sigma, Split, Upload, Workflow, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * Homepage, AI section: the AI Data Engineer drafting a pipeline, then test-running it.
 *
 * Built from the app's real pipeline canvas: its step types (Read data, Remove duplicates, Filter, Branch,
 * Quality checks, Aggregate, Write table: features/pipelines/graph.ts), its step ids (source_1, dedupe_1…) and
 * the sample workspace's orders table (5,475 rows, 11 columns). Connectors are d3 vertical links.
 *
 * One clock drives everything: the prompt types in, steps appear one by one with their connectors drawing,
 * then the test run walks the graph and the inspector follows it. It only runs while on screen; with reduced
 * motion, or paused, it shows the finished draft.
 */

type StepNode = {
  id: string;
  type: string;
  label: string;
  icon: LucideIcon;
  x: number;
  y: number;
  /** Position in the test run; steps that share a number run side by side. */
  run: number;
  inspect: [string, string][];
};

const NODES: StepNode[] = [
  { id: "source_1", type: "Read data", label: "Read orders", icon: Database, x: 300, y: 44, run: 0,
    inspect: [["Dataset", "orders"], ["Rows", "5,475"], ["Columns", "11"]] },
  { id: "dedupe_1", type: "Remove duplicates", label: "Remove duplicates", icon: Layers, x: 300, y: 118, run: 1,
    inspect: [["Key", "order_id"], ["Keeps", "One row per key"]] },
  { id: "filter_1", type: "Filter", label: "No test orders", icon: Filter, x: 300, y: 192, run: 2,
    inspect: [["Keep rows where", "is_test = false"]] },
  { id: "branch_1", type: "Branch", label: "Paid orders", icon: Split, x: 300, y: 266, run: 3,
    inspect: [["If", "status = 'paid'"], ["Else", "unpaid_orders"]] },
  { id: "validate_1", type: "Quality checks", label: "Quality gate", icon: ShieldCheck, x: 186, y: 362, run: 4,
    inspect: [["Not empty", "order_id"], ["Unique", "order_id"], ["Unusual change", "amount"], ["If a check fails", "Stop the run"]] },
  { id: "destination_2", type: "Write table", label: "Unpaid orders", icon: Upload, x: 414, y: 362, run: 4,
    inspect: [["Table", "unpaid_orders"], ["Layer", "Silver"]] },
  { id: "aggregate_1", type: "Aggregate", label: "Daily revenue", icon: Sigma, x: 186, y: 436, run: 5,
    inspect: [["Group by", "day, region"], ["Total", "sum(amount) as revenue"]] },
  { id: "destination_1", type: "Write table", label: "Gold table", icon: Upload, x: 186, y: 510, run: 6,
    inspect: [["Table", "daily_revenue"], ["Layer", "Gold"]] },
];

const EDGES: { from: string; to: string; label?: string }[] = [
  { from: "source_1", to: "dedupe_1" },
  { from: "dedupe_1", to: "filter_1" },
  { from: "filter_1", to: "branch_1" },
  { from: "branch_1", to: "validate_1", label: "Paid" },
  { from: "branch_1", to: "destination_2", label: "Else" },
  { from: "validate_1", to: "aggregate_1" },
  { from: "aggregate_1", to: "destination_1" },
];

const PALETTE: { group: string; steps: { label: string; icon: LucideIcon }[] }[] = [
  { group: "Start and read", steps: [{ label: "Read data", icon: Database }] },
  { group: "Shape rows", steps: [{ label: "Filter", icon: Filter }, { label: "Remove duplicates", icon: Layers }, { label: "Branch", icon: Split }] },
  { group: "Combine", steps: [{ label: "Aggregate", icon: Sigma }] },
  { group: "Quality", steps: [{ label: "Quality checks", icon: ShieldCheck }] },
  { group: "Write", steps: [{ label: "Write table", icon: Upload }] },
];

const PROMPT = "Daily revenue by region, without test orders";
const W = 204; // step width in canvas units
const H = 40;
const VIEW_H = 560;
// Crop the view to the steps, so the graph is as large as the space allows (on a phone above all).
const VIEW_X = Math.min(...NODES.map((n) => n.x)) - W / 2 - 4;
const VIEW_W = Math.max(...NODES.map((n) => n.x)) + W / 2 + 4 - VIEW_X;

// Timeline, in ms from the start of a loop.
const TYPE_START = 300;
const TYPE_MS = 32; // per character
const BUILD_START = TYPE_START + PROMPT.length * TYPE_MS + 300;
const BUILD_STEP = 300;
const RUN_START = BUILD_START + NODES.length * BUILD_STEP + 500;
const RUN_STEP = 560;
const RUN_LAST = Math.max(...NODES.map((n) => n.run));
const PASSED = RUN_START + (RUN_LAST + 1) * RUN_STEP;
const LOOP = PASSED + 4200;
const FINAL = PASSED + 1000; // the finished draft: shown before it plays, when paused and with reduced motion

const byId = new Map(NODES.map((n) => [n.id, n]));
const link = linkVertical<unknown, [number, number]>()
  .source((d) => (d as { s: [number, number] }).s)
  .target((d) => (d as { t: [number, number] }).t);
const edgePath = (from: StepNode, to: StepNode) => link({ s: [from.x, from.y + H / 2], t: [to.x, to.y - H / 2] } as never) ?? "";

type Status = "hidden" | "idle" | "running" | "done";

function statusAt(t: number, node: StepNode, order: number): Status {
  if (t < BUILD_START + order * BUILD_STEP) return "hidden";
  const start = RUN_START + node.run * RUN_STEP;
  if (t < start) return "idle";
  return t < start + RUN_STEP - 80 ? "running" : "done";
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function PipelineCanvas() {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(FINAL);
  const started = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const playing = visible && !paused && !reduced;

  useEffect(() => {
    if (!playing) return;
    // The first time it comes into view, start from an empty canvas; after a pause, carry on.
    let base = performance.now() - (started.current ? t : 0);
    started.current = true;
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      let el = now - base;
      if (el >= LOOP) {
        base = now;
        el = 0;
      }
      if (now - last > 40) {
        last = now;
        setT(el);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // t is read once, on resume, on purpose
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const time = reduced ? FINAL : t;
  const statuses = new Map(NODES.map((n, i) => [n.id, statusAt(time, n, i)]));
  const typed = PROMPT.slice(0, Math.max(0, Math.floor((time - TYPE_START) / TYPE_MS)));
  const running = time >= RUN_START && time < PASSED;
  const passed = time >= PASSED;
  const fading = time > LOOP - 500;

  // The inspector follows the newest step while drafting, the running step during the test run, then the gate.
  const shown = NODES.filter((n) => statuses.get(n.id) !== "hidden");
  const active =
    (running && NODES.find((n) => statuses.get(n.id) === "running")) ||
    (passed && byId.get("validate_1")) ||
    shown[shown.length - 1] ||
    NODES[0];

  return (
    <div ref={ref} className="s-pipe" data-fading={fading || undefined}>
      <div className="s-pipe__bar">
        <span className="s-pipe__title">
          <Workflow className="size-4" aria-hidden />
          <span className="s-pipe__crumb">Pipelines /</span> Daily revenue by region
        </span>
        <span className="s-pipe__prompt" aria-label={`Asked the AI Data Engineer: ${PROMPT}`}>
          <span className="s-pipe__who">AI Data Engineer</span>
          <span aria-hidden>
            {typed}
            {typed.length < PROMPT.length && <span className="s-pipe__caret" />}
          </span>
        </span>
        <span className="s-pipe__actions">
          <span className="s-pipe__status" data-state={passed ? "passed" : running ? "running" : "draft"}>
            {passed ? "Test run passed" : running ? "Test run…" : "Draft, not saved"}
          </span>
          <span className="s-pipe__btn" data-on={running || undefined}>Test run</span>
          <span className="s-pipe__btn s-pipe__btn--approve" data-ready={passed || undefined}>Approve</span>
        </span>
      </div>

      <div className="s-pipe__body">
        <div className="s-pipe__palette" aria-hidden>
          {PALETTE.map(({ group, steps }) => (
            <div key={group} className="s-pipe__group">
              <p>{group}</p>
              {steps.map(({ label, icon: Icon }) => (
                <span key={label} className="s-pipe__tool">
                  <Icon className="size-3.5" />
                  {label}
                </span>
              ))}
            </div>
          ))}
        </div>

        <div className="s-pipe__canvas">
          <svg
            viewBox={`${VIEW_X} 0 ${VIEW_W} ${VIEW_H}`}
            role="img"
            aria-label="A pipeline drafted by the AI Data Engineer: read orders, remove duplicates, drop test orders, branch on paid orders, a quality gate, daily revenue by region, then a Gold table. Unpaid orders go to their own table."
          >
            {EDGES.map((e) => {
              const from = byId.get(e.from)!;
              const to = byId.get(e.to)!;
              const drawn = statuses.get(e.to) !== "hidden";
              const flowing = statuses.get(e.to) === "running";
              const lit = statuses.get(e.to) === "done" || flowing;
              const d = edgePath(from, to);
              return (
                <g key={`${e.from}-${e.to}`}>
                  <path d={d} pathLength={1} className="s-pipe__edge" data-drawn={drawn || undefined} data-lit={lit || undefined} />
                  {flowing && <path d={d} pathLength={1} className="s-pipe__flow" />}
                  {e.label && drawn && (
                    <text x={(from.x + to.x) / 2 + (to.x < from.x ? -14 : 14)} y={(from.y + to.y) / 2 + 4} textAnchor={to.x < from.x ? "end" : "start"} className="s-pipe__edgelabel">
                      {e.label}
                    </text>
                  )}
                </g>
              );
            })}
            {NODES.map((n) => {
              const status = statuses.get(n.id)!;
              const Icon = n.icon;
              return (
                <g key={n.id} className="s-pipe__node" data-status={status} data-active={n === active || undefined} transform={`translate(${n.x - W / 2} ${n.y - H / 2})`}>
                  <text x={0} y={-7} className="s-pipe__id">{n.id}</text>
                  <rect width={W} height={H} rx={7} className="s-pipe__box" />
                  <rect x={0.5} y={0.5} width={H - 1} height={H - 1} rx={6.5} className="s-pipe__chip" />
                  <Icon x={(H - 16) / 2} y={(H - 16) / 2} width={16} height={16} className="s-pipe__icon" aria-hidden />
                  <text x={H + 12} y={H / 2 + 4.5} className="s-pipe__label">{n.label}</text>
                  {status === "running" && <circle cx={W - 18} cy={H / 2} r={6} className="s-pipe__spin" />}
                  {status === "done" && <Check x={W - 26} y={H / 2 - 8} width={16} height={16} className="s-pipe__done" aria-hidden />}
                </g>
              );
            })}
          </svg>
          {!reduced && (
            <button type="button" className="s-pipe__toggle" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the animation" : "Pause the animation"}>
              {paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}
            </button>
          )}
        </div>

        <aside className="s-pipe__inspector" aria-label="Selected step">
          <div className="s-pipe__head">
            <span className="s-pipe__chip-lg"><active.icon className="size-4" aria-hidden /></span>
            <span>
              <span className="s-pipe__id-lg">{active.id}</span>
              <span className="s-pipe__name">{active.label}</span>
            </span>
          </div>
          <div className="s-pipe__card">
            <p className="s-pipe__kind">{active.type}</p>
            <dl>
              {active.inspect.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="s-pipe__card">
            <p className="s-pipe__kind">Alerts</p>
            <dl>
              <div>
                <dt>On failure</dt>
                <dd>Email the owner</dd>
              </div>
            </dl>
          </div>
          <p className="s-pipe__note">Nothing is saved until you approve it.</p>
        </aside>
      </div>

    </div>
  );
}
