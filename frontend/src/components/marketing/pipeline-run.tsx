"use client";

import { Check, Combine, Database, FileSpreadsheet, Filter, Layers, Play, ShieldCheck, Sigma, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Seen } from "@/components/marketing/seen";

import "./pipeline-run.css";

/*
 * One sample pipeline, run for real numbers: 8 orders in, 5 kept, joined to 4 customers, 3 regions out.
 * The totals add up on purpose (4,620 + 2,150 + 720 = 7,490, the five kept orders): change one, change all.
 * Step names and types are the pipeline editor's own (features/pipelines/graph.ts).
 */
const ORDERS = [
  ["1041", "C1", "3 Nov", "1,240", "paid"],
  ["1041", "C1", "3 Nov", "1,240", "paid"],
  ["1042", "C3", "3 Nov", "", "paid"],
  ["1043", "C2", "4 Nov", "860", "refunded"],
  ["1044", "C2", "4 Nov", "2,150", "paid"],
  ["1045", "C3", "4 Nov", "1,480", "paid"],
  ["1046", "C1", "5 Nov", "1,900", "paid"],
  ["1047", "C4", "5 Nov", "720", "paid"],
];
const COLUMNS = ["order_id", "customer_id", "ordered_at", "amount", "status"];
/** The orders a step receives, with the ones it drops marked. */
const orders = (gone: number[], drop?: number, why?: string) =>
  ORDERS.flatMap((cells, i) => (gone.includes(i) ? [] : [{ cells, why: i === drop ? why : undefined }]));

type Step = {
  icon: typeof Check;
  name: string;
  type: string;
  out: string;
  note: string;
  columns: string[];
  rows: { cells: string[]; why?: string }[];
};

const STEPS: Step[] = [
  { icon: Database, name: "Read orders", type: "Read data", out: "8 rows", note: "The orders table, synced from PostgreSQL over a read-only connection.", columns: COLUMNS, rows: orders([]) },
  { icon: Layers, name: "Remove duplicates", type: "Remove duplicates", out: "7 rows", note: "Keeps one row per order_id. Order 1041 arrived twice.", columns: COLUMNS, rows: orders([], 1, "Duplicate") },
  { icon: Filter, name: "Paid only", type: "Filter", out: "6 rows", note: "Keeps rows where status is paid. One order was refunded.", columns: COLUMNS, rows: orders([1], 3, "Refunded") },
  { icon: ShieldCheck, name: "Quality gate", type: "Quality checks", out: "5 rows", note: "Every order needs an amount. The one without it is dropped here, before it reaches a total.", columns: COLUMNS, rows: orders([1, 3], 2, "No amount") },
  {
    icon: FileSpreadsheet, name: "Read customers", type: "Read data", out: "4 rows", note: "An uploaded spreadsheet, customers.xlsx.",
    columns: ["customer_id", "name", "region"],
    rows: [["C1", "Asha Rao", "South"], ["C2", "Vikram N", "North"], ["C3", "Meera K", "South"], ["C4", "Kabir S", "West"]].map((cells) => ({ cells })),
  },
  {
    icon: Combine, name: "Add region", type: "Join", out: "5 rows", note: "Matches orders to customers on customer_id, so each order knows its region.",
    columns: ["order_id", "name", "region", "amount"],
    rows: [["1041", "Asha Rao", "South", "1,240"], ["1044", "Vikram N", "North", "2,150"], ["1045", "Meera K", "South", "1,480"], ["1046", "Asha Rao", "South", "1,900"], ["1047", "Kabir S", "West", "720"]].map((cells) => ({ cells })),
  },
  {
    icon: Sigma, name: "Total by region", type: "Aggregate", out: "3 rows", note: "Groups by region, then counts the orders and sums the amount.",
    columns: ["region", "orders", "revenue"],
    rows: [["South", "3", "4,620"], ["North", "1", "2,150"], ["West", "1", "720"]].map((cells) => ({ cells })),
  },
  {
    icon: Upload, name: "revenue_by_region", type: "Write table", out: "Gold", note: "Saved as a Gold table. Dashboards, questions and share links read from here.",
    columns: ["region", "orders", "revenue"],
    rows: [["South", "3", "4,620"], ["North", "1", "2,150"], ["West", "1", "720"]].map((cells) => ({ cells })),
  },
];
const NUMERIC = ["amount", "orders", "revenue"];

/** Wires between the steps, in the canvas's own units (1000 x 268). `after` is the step that has to finish first. */
const WIRES = [
  { after: 0, d: "M230 66H270" },
  { after: 1, d: "M470 66H510" },
  { after: 2, d: "M710 66H750" },
  { after: 3, d: "M950 66H967Q975 66 975 74V126Q975 134 967 134H258Q250 134 250 142V194Q250 202 258 202H270" },
  { after: 4, d: "M230 202H270" },
  { after: 5, d: "M470 202H510" },
  { after: 6, d: "M710 202H750" },
];

export function PipelineRun() {
  const [on, setOn] = useState(3);
  /** Steps finished so far. Starts complete, so without JavaScript or motion the pipeline shows its last run. */
  const [done, setDone] = useState(STEPS.length);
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
      if (step < STEPS.length) setOn(step);
      else clearInterval(timer.current);
    }, 800);
  }, []);

  const pick = (i: number) => {
    clearInterval(timer.current);
    setDone(STEPS.length);
    setOn(i);
  };

  const running = done < STEPS.length;
  const step = STEPS[on];
  return (
    <Seen className="p-run" onSeen={run}>
      <div className="p-bar">
        <b>Revenue by region</b>
        <span>{running ? `Running step ${done + 1} of ${STEPS.length}` : "Finished, 8 orders in and 3 regions out"}</span>
        <button type="button" onClick={run} disabled={running}>
          <Play aria-hidden /> Run again
        </button>
      </div>

      <div className="p-canvas">
        <svg viewBox="0 0 1000 268" preserveAspectRatio="none" aria-hidden>
          {WIRES.map(({ after, d }) => (
            <g key={d}>
              <path d={d} />
              <path d={d} pathLength={1} data-on={done > after || undefined} />
            </g>
          ))}
        </svg>
        <ol>
          {STEPS.map(({ icon: Icon, name, type, out }, i) => (
            <li key={name}>
              <button type="button" aria-pressed={i === on} data-state={i < done ? "done" : i === done ? "running" : "waiting"} onClick={() => pick(i)}>
                <Icon aria-hidden />
                <span>
                  <b>{name}</b>
                  <small>{type}</small>
                </span>
                <em>{i < done ? out : i === done ? "Running" : "Waiting"}</em>
              </button>
            </li>
          ))}
        </ol>
      </div>

      <div className="p-out">
        <div>
          <h3 className="d-h4">{step.name}</h3>
          <p>{step.note}</p>
        </div>
        <div className="p-table">
          <table key={step.name}>
            <caption className="sr-only">Rows at the step {step.name}</caption>
            <thead>
              <tr>
                {step.columns.map((c) => (
                  <th key={c} scope="col" data-col={c} data-num={NUMERIC.includes(c) || undefined}>
                    {c}
                  </th>
                ))}
                <td />
              </tr>
            </thead>
            <tbody>
              {step.rows.map(({ cells, why }, r) => (
                <tr key={r} data-dropped={why ? "" : undefined}>
                  {cells.map((cell, c) => (
                    <td key={c} data-col={step.columns[c]} data-num={NUMERIC.includes(step.columns[c]) || undefined}>
                      {cell || "empty"}
                    </td>
                  ))}
                  <td>{why && <span>{why}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Seen>
  );
}
