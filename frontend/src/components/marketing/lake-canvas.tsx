"use client";

import { CalendarRange, Check, ChevronRight, Columns3, FolderOpen, Layers, Minus, Play, Plus, Repeat, Table2, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Seen } from "@/components/marketing/seen";

import "./lake-canvas.css";

/*
 * Bronze Parquet folders into an Apache Iceberg table, one snapshot a month.
 * The data is the open Data Engineering Practice set (Exercise 12): Divvy bike trips, January to March 2024.
 * Its own tests give the rows after each snapshot: 15,000, 29,920 and 44,900. Change one, change all.
 * Iceberg tables are on the roadmap (content/platform.ts), so the section says so.
 */
export const SNAPSHOTS = [
  { month: "January", folder: "year=2024/month=1", rows: 15_000, added: 15_000 },
  { month: "February", folder: "year=2024/month=2", rows: 29_920, added: 14_920 },
  { month: "March", folder: "year=2024/month=3", rows: 44_900, added: 14_980 },
];
const n = (v: number) => v.toLocaleString("en-US");

type Field = { label: string; value: string; code?: boolean };
type Node = { icon: LucideIcon; name: string; type: string; x: number; y: number; out: string; fields: Field[]; output: string; code: string };

const append = (i: number, x: number, y: number): Node => {
  const s = SNAPSHOTS[i];
  return {
    icon: Layers, name: `Append ${s.month}`, type: "Iceberg snapshot", x, y, out: `+${n(s.added)} rows`,
    fields: [
      { label: "Table", value: "bronze.trips", code: true },
      { label: "Rows from", value: s.folder, code: true },
      { label: "Snapshot property", value: `bronze.partition = ${s.folder}`, code: true },
      { label: "Commit", value: "Atomic: readers see all of the month or none of it" },
    ],
    output: `Snapshot ${i + 1} of 3. It adds ${n(s.added)} rows, so the table holds ${n(s.rows)}.`,
    code: `table.append(\n  january_rows,\n  snapshot_properties={\n    "bronze.partition":\n      "${s.folder}"\n  },\n)`.replace("january", s.month.toLowerCase()),
  };
};

const NODES: Node[] = [
  {
    icon: FolderOpen, name: "Bronze trips", type: "Parquet folders", x: 8, y: 24, out: "44,900 rows",
    fields: [
      { label: "Folder", value: "data/bronze/trips", code: true },
      { label: "Partitions", value: "year=2024/month=1 to 3", code: true },
      { label: "Contents", value: "Divvy bike trips, typed and deduplicated" },
    ],
    output: "Three monthly folders of bike trips, 44,900 rows in all.",
    code: `months = sorted(\n  Path(bronze_dir).glob(\n    "year=*/month=*"\n  ),\n  key=month_number,\n)`,
  },
  {
    icon: Columns3, name: "Drop columns", type: "Shape", x: 252, y: 24, out: "15 columns",
    fields: [
      { label: "Remove", value: "year, month", code: true },
      { label: "Why", value: "They came from the folder names. Iceberg works out the month from started_at." },
    ],
    output: "The same rows, with the 15 columns the table defines.",
    code: `df = pl.read_parquet(\n  folder / "*.parquet"\n).drop(\n  "year", "month",\n  strict=False,\n)`,
  },
  {
    icon: Table2, name: "Create table", type: "Iceberg table", x: 496, y: 24, out: "bronze.trips",
    fields: [
      { label: "Table", value: "bronze.trips", code: true },
      { label: "Identifier", value: "ride_id", code: true },
      { label: "Partition by", value: "month(started_at)", code: true },
      { label: "If it exists", value: "Drop and recreate, so a second run gives the same table" },
    ],
    output: "An empty table with an explicit schema. Anyone who filters on started_at reads only the months they need.",
    code: `table = catalog.create_table(\n  "bronze.trips",\n  schema=TRIPS,\n  partition_spec=\n    month("started_at"),\n)`,
  },
  {
    icon: Repeat, name: "For each month", type: "In date order", x: 28, y: 214, out: "",
    fields: [
      { label: "Loop over", value: "Bronze partitions" },
      { label: "Order", value: "Oldest first" },
      { label: "At a time", value: "1" },
    ],
    output: "Three passes, so the table ends with exactly three snapshots.",
    code: `for folder in months:\n  append_month(\n    table, folder\n  )`,
  },
  append(0, 330, 176),
  append(1, 470, 286),
  append(2, 330, 396),
];

/** Wires in the canvas's own units (700 x 500). `after` is the step that has to finish first. */
const WIRES = [
  { after: 0, d: "M204 82H252" },
  { after: 1, d: "M448 82H496" },
  { after: 2, d: "M594 108V136Q594 146 584 146H18Q8 146 8 156V274Q8 284 18 284H28" },
  { after: 3, d: "M224 284H268Q278 284 278 274V244Q278 234 288 234H330" },
  { after: 4, d: "M224 308H400Q410 308 410 318V334Q410 344 420 344H470" },
  { after: 5, d: "M224 332H268Q278 332 278 342V444Q278 454 288 454H330" },
];

const LIBRARY = [
  { group: "Read", items: [0] },
  { group: "Shape", items: [1] },
  { group: "Lakehouse", items: [2, 4] },
  { group: "Flow", items: [3] },
];
const PANES = ["Config", "Output", "Code"] as const;
const ZOOM = [0.7, 0.85, 1, 1.15];

export function LakeCanvas() {
  const [on, setOn] = useState(5);
  /** Steps finished so far. Starts complete, so without JavaScript or motion the canvas shows its last run. */
  const [done, setDone] = useState(NODES.length);
  const [asOf, setAsOf] = useState(2);
  const [pane, setPane] = useState<(typeof PANES)[number]>("Config");
  const [zoom, setZoom] = useState(2);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);

  const run = useCallback(() => {
    clearInterval(timer.current);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let step = 0;
    setDone(0);
    setOn(0);
    timer.current = setInterval(() => {
      step += 1;
      setDone(step);
      if (step > 4) setAsOf(step - 5);
      if (step < NODES.length) setOn(step);
      else clearInterval(timer.current);
    }, 750);
  }, []);

  const stop = () => {
    clearInterval(timer.current);
    setDone(NODES.length);
  };
  const pick = (i: number) => {
    stop();
    setOn(i);
    if (i > 3) setAsOf(i - 4);
  };

  const running = done < NODES.length;
  const node = NODES[on];
  const committed = Math.max(0, done - 4);
  const shown = SNAPSHOTS[Math.min(asOf, committed - 1)];

  return (
    <Seen className="l-app" onSeen={run}>
      <div className="l-bar">
        <p>
          Pipelines <ChevronRight aria-hidden /> <b>Bike trips to Iceberg</b>
          <small>
            {NODES.length} nodes, {WIRES.length} wires
          </small>
        </p>
        <span className="l-soon">In development</span>
        <button type="button" onClick={run} disabled={running}>
          <Play aria-hidden /> {running ? "Running" : "Run again"}
        </button>
      </div>

      <div className="l-body">
        <nav className="l-lib" aria-label="Steps in this pipeline">
          <b>Nodes</b>
          {LIBRARY.map(({ group, items }) => (
            <div key={group}>
              <small>{group}</small>
              {items.map((i) => {
                const { icon: Icon, name, type } = NODES[i];
                return (
                  <button key={i} type="button" onClick={() => pick(i)}>
                    <Icon aria-hidden /> {i === 4 ? "Append snapshot" : i === 0 ? type : name}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="l-canvas">
          <div className="l-scroll">
            <div className="l-world" style={{ "--z": ZOOM[zoom] } as React.CSSProperties}>
              <svg viewBox="0 0 700 500" aria-hidden>
                {WIRES.map(({ after, d }) => (
                  <g key={d}>
                    <path d={d} />
                    <path d={d} pathLength={1} data-on={done > after || undefined} />
                  </g>
                ))}
              </svg>
              <ol>
                {NODES.map(({ icon: Icon, name, type, out, x, y }, i) => {
                  const state = i < done ? "done" : i === done ? "running" : "waiting";
                  return (
                    <li key={name} style={{ "--x": `${x}px`, "--y": `${y}px` } as React.CSSProperties}>
                      <button type="button" aria-pressed={i === on} data-state={state} onClick={() => pick(i)}>
                        <span className="l-node">
                          <Icon aria-hidden />
                          <span>
                            <b>{name}</b>
                            <small>{type}</small>
                          </span>
                          {state === "done" && <Check className="l-ok" aria-label="Done" />}
                        </span>
                        {i === 3 ? (
                          <span className="l-ports">
                            {SNAPSHOTS.map((s) => (
                              <em key={s.month}>{s.month}</em>
                            ))}
                          </span>
                        ) : (
                          <em>{state === "done" ? out : state === "running" ? "Running" : "Waiting"}</em>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
          <div className="l-zoom">
            <button type="button" aria-label="Zoom out" disabled={zoom === 0} onClick={() => setZoom(zoom - 1)}>
              <Minus aria-hidden />
            </button>
            <span>{Math.round(ZOOM[zoom] * 100)}%</span>
            <button type="button" aria-label="Zoom in" disabled={zoom === ZOOM.length - 1} onClick={() => setZoom(zoom + 1)}>
              <Plus aria-hidden />
            </button>
          </div>
        </div>

        <aside className="l-side" aria-label={`Settings of ${node.name}`}>
          <div className="l-side__head">
            <node.icon aria-hidden />
            <span>
              <b>{node.name}</b>
              <small>{node.type}</small>
            </span>
          </div>
          <div className="l-panes" role="group" aria-label="What to show">
            {PANES.map((p) => (
              <button key={p} type="button" aria-pressed={p === pane} onClick={() => setPane(p)}>
                {p}
              </button>
            ))}
          </div>
          {pane === "Config" && (
            <dl>
              {node.fields.map(({ label, value, code }) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd data-code={code || undefined}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {pane === "Output" && <p>{node.output}</p>}
          {pane === "Code" && (
            <pre tabIndex={0}>
              <code>{node.code}</code>
            </pre>
          )}
        </aside>
      </div>

      <div className="l-time">
        <div>
          <h3 className="d-h4">
            <CalendarRange aria-hidden /> Read the table as it was
          </h3>
          <p aria-live={running ? "off" : "polite"}>
            {committed ? (
              <>
                After {shown.month}, bronze.trips held <b>{n(shown.rows)}</b> rows.
              </>
            ) : (
              "No snapshots yet."
            )}
          </p>
        </div>
        <div className="l-snaps" role="group" aria-label="Snapshot">
          {SNAPSHOTS.map((s, i) => (
            <button
              key={s.month}
              type="button"
              disabled={i >= committed}
              aria-pressed={committed > 0 && s === shown}
              onClick={() => (stop(), setAsOf(i))}
            >
              <i style={{ "--h": s.rows / 44_900 } as React.CSSProperties} />
              <b>{s.month}</b>
              <small>{i < committed ? `${n(s.rows)} rows` : "Not written"}</small>
            </button>
          ))}
        </div>
      </div>
    </Seen>
  );
}
