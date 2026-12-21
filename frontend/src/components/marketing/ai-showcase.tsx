"use client";

import Image from "next/image";
import { useRef, useState, type KeyboardEvent } from "react";
import { PipelineCanvas } from "@/components/marketing/pipeline-canvas";

/**
 * Homepage, AI section: the AI features as a list, beside one large view of the app showing the chosen one.
 *
 * Every view is the real app. The pictures are captures of the Acme Retail sample workspace
 * (public/product/ai-*.webp), and the pipeline is drawn from the app's own step types. Under the view, a receipt line says where
 * the answer came from, as the app does.
 */

type Feature = {
  id: string;
  title: string;
  text: string;
  receipt: string[];
  view: { src: string; alt: string } | "pipeline";
};

const FEATURES: Feature[] = [
  {
    id: "ask",
    title: "Ask in plain English",
    text: "Type a question and get a chart with a one-line answer. Vyuham checks every column, filter and date against your tables before it runs the query.",
    receipt: ["Ask", "used 48 rows, all of revenue_by_channel"],
    view: {
      src: "/product/ai-ask.webp",
      alt: "Ask in Vyuham: the question revenue by channel, answered with a bar chart, the line Direct leads with 41% of total revenue, and a note that it used 48 rows, all of revenue_by_channel.",
    },
  },
  {
    id: "why",
    title: "Find out why it changed",
    text: "When a number moves, the Why panel shows which segments drove the change, so you don't have to slice it by hand.",
    receipt: ["Sales dashboard", "Nov 26 compared with Oct 26", "paid orders: 95% of the change"],
    view: {
      src: "/product/ai-why.webp",
      alt: "The Why panel under a revenue chart: total amount rose 25% from October to November 2026, and paid orders account for 95% of the change.",
    },
  },
  {
    id: "forecast",
    title: "See where it is heading",
    text: "Line charts on a dashboard can show a forecast next to the actuals, with the range it expects and how far off it was on past periods.",
    receipt: ["Sales dashboard", "next 6 months", "95% range", "off by 7% on past periods"],
    view: {
      src: "/product/ai-forecast.webp",
      alt: "A revenue line from December 2025 to November 2026, continued as a dashed forecast to May 2027 with a dotted 95% range.",
    },
  },
  {
    id: "quality",
    title: "Catch unusual changes",
    text: "Your quality checks run each time a dataset refreshes. Add the Unusual change rule and Vyuham warns you when a value jumps or drops outside its normal range.",
    receipt: ["orders", "3 checks, all passed", "usual range 27,586 to 86,280"],
    view: {
      src: "/product/ai-quality.webp",
      alt: "Quality checks on the orders dataset: order_id is never blank, channel is one of four values, and the daily total of amount stays in its usual range, all passed, with a chart of the usual range.",
    },
  },
  {
    id: "sql",
    title: "Write and fix SQL with AI",
    text: "In the SQL Workbench, AI writes a query from a question, explains one, fixes an error or suggests a faster version.",
    receipt: ["SQL Workbench", "DuckDB", "48 rows in 403 ms"],
    view: {
      src: "/product/ai-sql.webp",
      alt: "The SQL Workbench: paid revenue and orders by region and month, the AI button beside Run, and the results table.",
    },
  },
  {
    id: "pipeline",
    title: "Describe a pipeline, get a draft",
    text: "Tell the AI Data Engineer what table you need. It drafts the pipeline on the canvas and test-runs it. Nothing is saved until you approve it.",
    receipt: ["Pipelines", "drafted from one sentence", "test run before you approve"],
    view: "pipeline",
  },
];

export function AiShowcase() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const feature = FEATURES[active];

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = FEATURES.length - 1;
    const next =
      e.key === "ArrowDown" || e.key === "ArrowRight" ? (active === last ? 0 : active + 1)
      : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (active === 0 ? last : active - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="s-show">
      <div role="tablist" aria-label="AI in Vyuham" aria-orientation="vertical" className="s-show__tabs">
        {FEATURES.map((f, i) => (
          <button
            key={f.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`ai-tab-${f.id}`}
            aria-selected={i === active}
            aria-controls="ai-panel"
            tabIndex={i === active ? 0 : -1}
            className="s-show__tab"
            onClick={() => setActive(i)}
            onKeyDown={onKeyDown}
          >
            <span className="s-show__num">{String(i + 1).padStart(2, "0")}</span>
            <span className="s-show__title">{f.title}</span>
            {i === active && <span className="s-show__text">{f.text}</span>}
          </button>
        ))}
      </div>

      <div className="s-show__stage">
        {/* Narrow screens show the description here, under the row of tabs (CSS hides one of the two) */}
        <p className="s-show__lede">{feature.text}</p>
        <div id="ai-panel" role="tabpanel" aria-labelledby={`ai-tab-${feature.id}`} className="s-show__frame" data-enter key={feature.id}>
          {feature.view === "pipeline" ? (
            <PipelineCanvas />
          ) : (
            <Image src={feature.view.src} alt={feature.view.alt} fill sizes="(min-width: 1440px) 850px, (min-width: 1024px) 60vw, 100vw" />
          )}
        </div>
        <p className="s-show__receipt">
          {feature.receipt.map((r) => (
            <span key={r}>{r}</span>
          ))}
        </p>
      </div>
    </div>
  );
}
