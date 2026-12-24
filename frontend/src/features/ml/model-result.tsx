"use client";

import { scaleLinear } from "d3-scale";
import { LoaderCircle } from "lucide-react";
import Link from "next/link";

import { InlineAlert } from "@/components/app/inline-alert";
import { Panel } from "@/components/app/panel";
import { Button, buttonVariants } from "@/components/ui/button";
import { useMe } from "@/features/auth/hooks";

import { isTraining, useModel, useSavePredictions, type Model, type ModelResult } from "./api";
import { formatScore, headline, percent } from "./headline";

const nf = new Intl.NumberFormat("en-US");

/** One run: training, failed, or its result. */
export function ModelView({ run }: { run: Model }) {
  const q = useModel(run);
  const m = q.data;

  if (isTraining(m)) {
    return (
      <Panel role="status" className="flex items-start gap-3">
        <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-highlight motion-reduce:animate-none" aria-hidden />
        <div>
          <p className="text-[14px] font-medium text-text">{m.status === "queued" ? "Waiting to train" : `Learning to predict ${m.target}`}</p>
          <p className="mt-1 text-[13px] text-muted">You can leave this page. The result will be here when you come back.</p>
          {q.isError && <p className="mt-2 text-[13px] text-accent">Couldn&apos;t check progress: {q.error.message}</p>}
        </div>
      </Panel>
    );
  }
  if (m.status === "failed" || !m.result) return <InlineAlert>{m.error ?? "Training failed. Train again."}</InlineAlert>;
  return <Result m={m} r={m.result} />;
}

function Result({ m, r }: { m: Model; r: ModelResult }) {
  const { title, detail } = headline(m);
  return (
    <Panel className="flex flex-col gap-7">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-text">{title}</h2>
          <p className="mt-1 max-w-[70ch] text-[14px] text-muted">{detail}</p>
          <p className="mt-1 max-w-[70ch] text-[13px] text-muted">
            Tested on {nf.format(r.rows_test)} {r.split === "time" ? "of the newest rows" : "rows"} it hadn&apos;t seen, after learning from {nf.format(r.rows_train)}
            {r.sampled ? ", a sample of your data" : ""}.
          </p>
        </div>
        {m.stale && <InlineAlert tone="info">This dataset has changed since the model was trained. Train again to use the new rows.</InlineAlert>}
        <Save m={m} r={r} />
      </div>

      <Scores m={m} r={r} />
      <div className="grid gap-7 lg:grid-cols-2">
        <Importances items={r.importances} />
        {m.task === "classification" ? <Confusion r={r} /> : <Scatter sample={r.sample} />}
      </div>
    </Panel>
  );
}

function Save({ m, r }: { m: Model; r: ModelResult }) {
  const permissions = useMe().data?.permissions ?? [];
  const save = useSavePredictions(m);
  if (m.predictions_dataset_id) {
    return (
      <Link href={`/data/${m.predictions_dataset_id}`} className={buttonVariants({ variant: "outline", className: "self-start" })}>
        Open the predictions
      </Link>
    );
  }
  if (!r.beat_baseline) return <p className="max-w-[70ch] text-[13px] text-muted">Its predictions aren&apos;t worth saving. Try other columns, or add rows.</p>;
  if (!permissions.includes("ml.write") || !permissions.includes("data.write")) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button className="self-start" onClick={() => save.mutate()} disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save predictions as a dataset"}
      </Button>
      {r.rows_unlabelled > 0 && <p className="text-[13px] text-muted">Includes the {nf.format(r.rows_unlabelled)} rows where {m.target} is empty.</p>}
      {save.isError && <InlineAlert>{save.error.message}</InlineAlert>}
    </div>
  );
}

const SCORES: Record<Model["task"], { key: string; label: string; format: (n: number) => string }[]> = {
  classification: [
    { key: "accuracy", label: "Right overall", format: percent },
    { key: "balanced_accuracy", label: "Right per value, on average", format: percent },
    { key: "f1", label: "F1 score", format: formatScore },
    { key: "roc_auc", label: "ROC AUC", format: formatScore },
  ],
  regression: [
    { key: "mae", label: "Average error", format: formatScore },
    { key: "rmse", label: "Typical error, large misses count more (RMSE)", format: formatScore },
    { key: "r2", label: "Variation explained (R²)", format: formatScore },
  ],
};

const th = "py-2 pr-4 text-left text-[12.5px] font-normal text-muted";
const td = "py-2 pr-4 text-[14px] tabular-nums";

function Scores({ m, r }: { m: Model; r: ModelResult }) {
  return (
    <table className="w-full max-w-xl border-collapse">
      <thead>
        <tr className="border-b border-line">
          <th scope="col" className={th}>Score</th>
          <th scope="col" className={th}>This model</th>
          <th scope="col" className={th}>Guessing</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {SCORES[m.task].filter((s) => r.metrics[s.key] != null).map((s) => (
          <tr key={s.key}>
            <th scope="row" className={th}>{s.label}</th>
            <td className={`${td} text-text`}>{s.format(r.metrics[s.key])}</td>
            <td className={`${td} text-muted`}>{r.baseline[s.key] == null ? "" : s.format(r.baseline[s.key])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Importances({ items }: { items: ModelResult["importances"] }) {
  const top = Math.max(...items.map((i) => i.importance), 0);
  return (
    <section className="min-w-0">
      <h3 className="text-[14px] font-medium text-text">What mattered most</h3>
      <ul className="mt-3 flex flex-col gap-2.5">
        {items.slice(0, 10).map(({ column, importance }) => {
          const share = top > 0 ? Math.max(0, importance / top) : 0;
          return (
            <li key={column}>
              <div className="flex justify-between gap-3 text-[13px]">
                <span className="truncate text-text">{column}</span>
                {share < 0.005 && <span className="shrink-0 text-muted">No effect</span>}
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-2" aria-hidden>
                <div className="h-full rounded-full bg-primary" style={{ width: `${share * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Rows are what the column really was, columns what the model said. */
function Confusion({ r }: { r: ModelResult }) {
  return (
    <section className="min-w-0">
      <h3 className="text-[14px] font-medium text-text">Where it was right and wrong</h3>
      <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Predicted against actual values">
        <table className="border-collapse text-[13px]">
          <thead>
            <tr>
              <th scope="col" className={th}>Actual</th>
              {r.classes.map((c) => <th key={c} scope="col" className={`${th} max-w-32 truncate`} title={c}>Said {c}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.confusion.map((row, i) => {
              const total = row.reduce((a, b) => a + b, 0);
              return (
                <tr key={r.classes[i]}>
                  <th scope="row" className={`${th} max-w-40 truncate`} title={r.classes[i]}>{r.classes[i]}</th>
                  {row.map((n, j) => (
                    <td
                      key={r.classes[j]}
                      className={`min-w-14 border border-line px-3 py-2 text-right tabular-nums ${i === j ? "font-semibold text-text" : "text-muted"}`}
                      style={{ backgroundColor: `color-mix(in srgb, var(--primary) ${total ? Math.round((n / total) * 28) : 0}%, transparent)` }}
                    >
                      {nf.format(n)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const W = 440;
const H = 260;
const M = { top: 10, right: 12, bottom: 38, left: 52 };
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

/** Test rows: actual value across, predicted value up. On the line means exactly right. */
function Scatter({ sample }: { sample: ModelResult["sample"] }) {
  if (!sample.length) return null;
  const values = sample.flatMap((p) => [p.actual, p.predicted]);
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const domain = scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).nice(5).domain();
  const x = scaleLinear().domain(domain).range([M.left, W - M.right]);
  const y = scaleLinear().domain(domain).range([H - M.bottom, M.top]);
  return (
    <section className="min-w-0">
      <h3 className="text-[14px] font-medium text-text">Predicted against actual</h3>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${sample.length} test rows, predicted value against actual value. Closer to the diagonal line is better.`} className="mt-2 w-full max-w-[520px]">
        {y.ticks(5).map((t) => (
          <g key={t} fontSize={11} fill="var(--muted)">
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
            <text x={M.left - 6} y={y(t)} dy="0.32em" textAnchor="end">{compact.format(t)}</text>
            <text x={x(t)} y={H - M.bottom + 15} textAnchor="middle">{compact.format(t)}</text>
          </g>
        ))}
        <line x1={x(domain[0])} y1={y(domain[0])} x2={x(domain[1])} y2={y(domain[1])} stroke="var(--muted)" strokeDasharray="4 4" />
        {sample.map((p, i) => (
          <circle key={i} cx={x(p.actual)} cy={y(p.predicted)} r={3} fill="var(--primary)" fillOpacity={0.65}>
            <title>{`Actual ${formatScore(p.actual)}, predicted ${formatScore(p.predicted)}`}</title>
          </circle>
        ))}
        <text x={(M.left + W - M.right) / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--muted)">Actual value</text>
      </svg>
      <p className="text-[12.5px] text-muted">Each dot is a test row, with the predicted value upwards. On the dashed line, the model was exactly right.</p>
    </section>
  );
}
