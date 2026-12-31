"use client";

import { useState } from "react";

import { WhyExplorer } from "@/components/marketing/why-explorer";
import type { SolutionId } from "@/content/solutions";

import "./solution-examples.css";

/*
 * One worked example for each Solutions page. The rows are made up, except the sales ones, which are the sample
 * workspace's. Every figure on screen is added up from the rows here, so a chart can't disagree with its table.
 */

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
const change = (now: number, before: number) => {
  const pct = ((now - before) / before) * 100;
  return `${pct < 0 ? "Down" : "Up"} ${Math.abs(pct).toFixed(1)}%`;
};

function Rows({ head, rows, label }: { head: string[]; rows: (string | number)[][]; label: string }) {
  return (
    <details className="x-rows">
      <summary>{label}</summary>
      <div tabIndex={0} role="region" aria-label={label}>
        <table>
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Figures({ items }: { items: { name: string; value: string; note?: string }[] }) {
  return (
    <dl className="x-figures" aria-live="polite">
      {items.map(({ name, value, note }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>
            {value} {note && <small>{note}</small>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

type Line = { name: string; values: number[]; hot?: boolean };

/** Lines over time. Each step is a button, so pointing, tapping or tabbing to it reads out its figures above the chart. */
function LineChart({ steps, lines, max, ticks, format, picked, onPick, limit }: { steps: { short: string; label: string }[]; lines: Line[]; max: number; ticks: number[]; format: (n: number) => string; picked: number; onPick: (i: number) => void; limit?: { value: number; name: string } }) {
  const x = (i: number) => ((i + 0.5) / steps.length) * 100;
  const y = (v: number) => 100 - (v / max) * 100;
  return (
    <div className="x-line">
      <div className="x-plot">
        {ticks.map((t) => (
          <span key={t} className="x-tick" style={{ top: `${y(t)}%` }}>
            {format(t)}
          </span>
        ))}
        {limit && (
          <span className="x-limit" style={{ top: `${y(limit.value)}%` }}>
            {limit.name}
          </span>
        )}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {lines.map((l) => (
            <polyline key={l.name} data-hot={l.hot || undefined} points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
          ))}
        </svg>
        {lines.map((l) => (
          <span key={l.name}>
            <i className="x-dot" data-hot={l.hot || undefined} style={{ left: `${x(picked)}%`, top: `${y(l.values[picked])}%` }} aria-hidden />
            {lines.length > 1 && (
              <b className="x-name" data-hot={l.hot || undefined} style={{ left: `${x(0)}%`, top: `${y(l.values[0])}%` }}>
                {l.name}
              </b>
            )}
          </span>
        ))}
        <div className="x-steps" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((s, i) => (
            <button key={s.label} type="button" aria-pressed={i === picked} aria-label={`${s.label}: ${lines.map((l) => `${l.name} ${format(l.values[i])}`).join(", ")}`} onPointerEnter={() => onPick(i)} onFocus={() => onPick(i)} onClick={() => onPick(i)}>
              <span>{s.short}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- SaaS ---------- */

const PLANS = { Basic: 29, Team: 99, Business: 299 } as const;
const SAAS = [
  { month: "July", Basic: 84, Team: 31, Business: 6, spend: 14200 },
  { month: "August", Basic: 91, Team: 34, Business: 7, spend: 14800 },
  { month: "September", Basic: 97, Team: 38, Business: 7, spend: 15100 },
  { month: "October", Basic: 108, Team: 41, Business: 9, spend: 16900 },
  { month: "November", Basic: 117, Team: 47, Business: 10, spend: 17300 },
  { month: "December", Basic: 126, Team: 52, Business: 12, spend: 17600 },
];
const planNames = Object.keys(PLANS) as (keyof typeof PLANS)[];
const MRR = SAAS.map((m) => sum(planNames.map((p) => m[p] * PLANS[p])));

function SaasExample() {
  const [at, setAt] = useState(SAAS.length - 1);
  const month = SAAS[at];
  const top = Math.max(...planNames.map((p) => SAAS.at(-1)![p] * PLANS[p]));
  return (
    <>
      <Figures
        items={[
          { name: `MRR in ${month.month}`, value: money(MRR[at]), note: at ? `${change(MRR[at], MRR[at - 1])} on ${SAAS[at - 1].month}` : undefined },
          { name: "Spend", value: money(month.spend) },
          { name: "Net burn", value: money(month.spend - MRR[at]) },
          { name: "Paying customers", value: String(sum(planNames.map((p) => month[p]))) },
        ]}
      />
      <div className="x-split">
        <LineChart
          steps={SAAS.map((m) => ({ short: m.month.slice(0, 3), label: m.month }))}
          lines={[
            { name: "Spend", values: SAAS.map((m) => m.spend) },
            { name: "MRR", values: MRR, hot: true },
          ]}
          max={20000}
          ticks={[0, 5000, 10000, 15000, 20000]}
          format={money}
          picked={at}
          onPick={setAt}
        />
        <div>
          <h3>Revenue by plan, {month.month}</h3>
          <ul className="x-bars">
            {planNames.map((p) => (
              <li key={p}>
                <span>{p}</span>
                <i style={{ width: `${((month[p] * PLANS[p]) / top) * 100}%` }} aria-hidden />
                <b>{money(month[p] * PLANS[p])}</b>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <Rows
        label="See the sample rows"
        head={["Month", "Plan", "Customers", "Revenue"]}
        rows={SAAS.flatMap((m) => planNames.map((p) => [m.month, p, m[p], money(m[p] * PLANS[p])]))}
      />
    </>
  );
}

/* ---------- Finance ---------- */

const NOVEMBER: Record<string, number> = { Software: 6310, Marketing: 7900, Travel: 2140, Office: 4660 };
const LEDGER: [day: number, vendor: string, category: string, amount: number][] = [
  [1, "Harbour Street Offices", "Office", 4200],
  [2, "Meridian Hosting", "Software", 3180],
  [3, "Larkspur Design Studio", "Marketing", 2600],
  [5, "Tally Rail", "Travel", 412],
  [8, "Quill Payroll", "Software", 640],
  [9, "Fernway Print", "Marketing", 1150],
  [11, "Copperfield Events", "Marketing", 6800],
  [12, "Greenline Couriers", "Office", 285],
  [15, "Meridian Hosting", "Software", 1960],
  [16, "Osprey Hotels", "Travel", 1318],
  [18, "Deskwise Support", "Software", 890],
  [19, "Larkspur Design Studio", "Marketing", 1400],
  [22, "Tally Rail", "Travel", 236],
  [23, "Corner Pantry", "Office", 174],
];
const CATEGORIES = Object.keys(NOVEMBER)
  .map((name) => ({ name, now: sum(LEDGER.filter((r) => r[2] === name).map((r) => r[3])), before: NOVEMBER[name] }))
  .sort((a, b) => b.now - a.now);
const DECEMBER = sum(LEDGER.map((r) => r[3]));
const LAST = sum(Object.values(NOVEMBER));

function FinanceExample() {
  const [picked, setPicked] = useState(CATEGORIES[0].name);
  const category = CATEGORIES.find((c) => c.name === picked)!;
  const rows = LEDGER.filter((r) => r[2] === picked).sort((a, b) => b[3] - a[3]);
  return (
    <>
      <Figures
        items={[
          { name: "Spend in December", value: money(DECEMBER), note: `${change(DECEMBER, LAST)} on November` },
          { name: "Average expense", value: money(DECEMBER / LEDGER.length) },
          { name: "Vendors", value: String(new Set(LEDGER.map((r) => r[1])).size) },
        ]}
      />
      <div className="x-split x-split--even">
        <div>
          <h3>Spend by category, December</h3>
          <div className="x-picks" role="group" aria-label="Category">
            {CATEGORIES.map((c) => (
              <button key={c.name} type="button" aria-pressed={c.name === picked} onClick={() => setPicked(c.name)}>
                <span>{c.name}</span>
                <i style={{ width: `${(c.now / CATEGORIES[0].now) * 100}%` }} aria-hidden />
                <b>{money(c.now)}</b>
              </button>
            ))}
          </div>
        </div>
        <div aria-live="polite">
          <h3>
            {picked}: {change(category.now, category.before).toLowerCase()} on November’s {money(category.before)}
          </h3>
          <table className="x-ledger">
            <thead>
              <tr>
                <th scope="col">Paid</th>
                <th scope="col">Vendor</th>
                <th scope="col">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([day, vendor, , amount]) => (
                <tr key={`${day}${vendor}`}>
                  <td>{day} Dec</td>
                  <td>{vendor}</td>
                  <td>{money(amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <Rows label="See all 14 sample rows" head={["Paid", "Vendor", "Category", "Amount"]} rows={LEDGER.map(([d, v, c, a]) => [`${d} Dec`, v, c, money(a)])} />
    </>
  );
}

/* ---------- Operations ---------- */

const LIMIT = 8;
/** Weekdays from Monday 7 December 2026: deliveries, and how many of them were late. */
const DELIVERIES: [day: number, name: string, all: number, late: number][] = [
  [7, "Monday", 412, 17],
  [8, "Tuesday", 398, 15],
  [9, "Wednesday", 405, 19],
  [10, "Thursday", 421, 16],
  [11, "Friday", 467, 24],
  [14, "Monday", 430, 18],
  [15, "Tuesday", 402, 17],
  [16, "Wednesday", 418, 22],
  [17, "Thursday", 436, 51],
  [18, "Friday", 471, 26],
];
const RATE = DELIVERIES.map(([, , all, late]) => (late / all) * 100);
const BAD = RATE.findIndex((r) => r > LIMIT);

function OperationsExample() {
  const [at, setAt] = useState(BAD);
  const [day, name, all, late] = DELIVERIES[at];
  return (
    <>
      <Figures
        items={[
          { name: `Late on ${name} ${day} December`, value: `${RATE[at].toFixed(1)}%`, note: RATE[at] > LIMIT ? "Over the 8% line: alert sent" : "Under the 8% line" },
          { name: "Deliveries", value: String(all) },
          { name: "Late", value: String(late) },
        ]}
      />
      <LineChart
        steps={DELIVERIES.map(([d, n]) => ({ short: `${n.slice(0, 3)} ${d}`, label: `${n} ${d} December` }))}
        lines={[{ name: "Late", values: RATE, hot: true }]}
        max={15}
        ticks={[0, 5, 10, 15]}
        format={(n) => `${Number(n.toFixed(1))}%`}
        picked={at}
        onPick={setAt}
        limit={{ value: LIMIT, name: "Alert above 8%" }}
      />
      <Rows label="See the sample rows" head={["Day", "Deliveries", "Late", "Late rate"]} rows={DELIVERIES.map(([d, n, a, l], i) => [`${n} ${d} Dec`, a, l, `${RATE[i].toFixed(1)}%`])} />
    </>
  );
}

const EXAMPLE: Record<SolutionId, () => React.ReactNode> = { saas: SaasExample, finance: FinanceExample, sales: WhyExplorer, operations: OperationsExample };

export function SolutionExample({ id }: { id: SolutionId }) {
  const Example = EXAMPLE[id];
  return <Example />;
}
