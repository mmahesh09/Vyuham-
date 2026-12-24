"use client";

import { Check, EyeOff } from "lucide-react";
import { useState } from "react";

import { FlickeringGrid } from "@/components/ui/flickering-grid";

import "./ml-preview.css";

/*
 * A look at Predict, before it ships (docs/plans/predict-a-column.md). Nothing here links to a working page.
 * The sample adds up on purpose: 200 test customers, 58 of whom left, so always guessing "stays" is right 71% of the
 * time (142 of 200). Each cut-off lists the customers flagged who left (hit) and who stayed (miss).
 */
export const TEST = 200;
export const LEFT = 58;
export const CUTOFFS = [
  { risk: 30, hit: 50, miss: 34 },
  { risk: 40, hit: 46, miss: 22 },
  { risk: 50, hit: 40, miss: 14 },
  { risk: 60, hit: 34, miss: 9 },
  { risk: 70, hit: 26, miss: 5 },
];
const right = ({ hit, miss }: (typeof CUTOFFS)[number]) => (hit + TEST - LEFT - miss) / TEST;
const pct = (v: number) => `${+(v * 100).toFixed(1)}%`;

const USED = ["plan", "months_active", "orders_90d", "support_tickets", "last_login"];
const SKIPPED = [
  ["customer_id", "Different on every row"],
  ["email", "Masked for your role"],
  ["churn_date", "Gives the answer away"],
];
const WEIGHTS = [
  ["orders_90d", 100],
  ["last_login", 72],
  ["support_tickets", 41],
  ["months_active", 26],
  ["plan", 12],
] as const;

export function MlPreview() {
  const [at, setAt] = useState(2);
  const cut = CUTOFFS[at];
  const models = [
    { name: "Gradient boosting", score: right(cut), best: true },
    { name: "Linear model", score: 0.79 },
    { name: "Always guess “stays”", score: 1 - LEFT / TEST },
  ];
  const cells = [
    { n: cut.hit, label: "flagged, and left", good: true },
    { n: cut.miss, label: "flagged, but stayed" },
    { n: LEFT - cut.hit, label: "missed, and left" },
    { n: TEST - LEFT - cut.miss, label: "left alone, and stayed", good: true },
  ];

  return (
    <section id="machine-learning" aria-labelledby="ml-title" className="m-sec">
      <FlickeringGrid className="m-grid" squareSize={3} gridGap={7} flickerChance={0.12} maxOpacity={0.32} color="#f76b15" aria-hidden />
      <div className="m-in">
        <div className="d-head">
          <p className="m-soon">Coming soon</p>
          <h2 id="ml-title" className="d-h2">
            Machine learning on the tables you already have
          </h2>
          <p className="d-lead">
            Pick a column to predict. Vyuham trains a few models, tests them on rows they never saw, and tells you if they
            beat a guess.
          </p>
        </div>

        <div className="m-app">
          <div className="m-bar">
            <b>Predict churned</b>
            <span>customers, sample data</span>
            <em>Design preview</em>
          </div>
          <div className="m-body">
            <div>
              <h3>Learns from</h3>
              <ul className="m-cols">
                {USED.map((c) => (
                  <li key={c}>
                    <Check aria-hidden /> <code>{c}</code>
                  </li>
                ))}
              </ul>
              <h3>Leaves out</h3>
              <ul className="m-cols m-cols--out">
                {SKIPPED.map(([c, why]) => (
                  <li key={c}>
                    <EyeOff aria-hidden />
                    <span>
                      <code>{c}</code>
                      <small>{why}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="m-main">
              <h3>How often each model is right</h3>
              <ul className="m-bars">
                {models.map(({ name, score, best }) => (
                  <li key={name} data-best={best || undefined}>
                    <span>{name}</span>
                    <b>{pct(score)}</b>
                    <i style={{ "--v": score } as React.CSSProperties} />
                  </li>
                ))}
              </ul>
              <label className="m-cut">
                <span>
                  Flag a customer when the risk is above <b>{cut.risk}%</b>
                </span>
                <input type="range" min={0} max={CUTOFFS.length - 1} step={1} value={at} onChange={(e) => setAt(+e.target.value)} aria-valuetext={`${cut.risk}%`} />
              </label>
              <dl className="m-cells" aria-live="polite">
                {cells.map(({ n, label, good }) => (
                  <div key={label} data-good={good || undefined}>
                    <dd>{n}</dd>
                    <dt>{label}</dt>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <h3>What mattered most</h3>
              <ul className="m-bars m-bars--thin">
                {WEIGHTS.map(([c, w]) => (
                  <li key={c}>
                    <code>{c}</code>
                    <i style={{ "--v": w / 100 } as React.CSSProperties} />
                  </li>
                ))}
              </ul>
              <p className="m-note">
                Out of {TEST} customers held back for testing, {LEFT} left. The model finds {cut.hit} of them.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
