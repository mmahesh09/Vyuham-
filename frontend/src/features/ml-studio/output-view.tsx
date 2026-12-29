"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";

import { ResultsGrid } from "@/features/sql-lab/results-grid";
import { cn } from "@/lib/utils";

import { Markdown } from "./markdown";
import type { Output } from "./notebook-model";
import { bestForm, plain, PLOTLY, readTable, TABLE, text, type Table } from "./outputs";

const LONG = 12_000; // characters shown before "Show all"

/** The results under a cell. */
export const Outputs = memo(function Outputs({ outputs }: { outputs: Output[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 px-3 py-3 sm:px-4" role="group" aria-label="Results">
      {outputs.map((o, i) => (
        <OneOutput key={i} output={o} />
      ))}
    </div>
  );
});

function OneOutput({ output: o }: { output: Output }) {
  if (o.output_type === "stream") return <Text value={text(o.text)} className={o.name === "stderr" ? "border-l-2 border-warning/60 pl-3 text-muted" : undefined} />;
  if (o.output_type === "error") {
    const trace = plain((o.traceback ?? []).join("\n"));
    return (
      <div role="alert" className="min-w-0 rounded-lg border border-accent/30 bg-accent/[0.06] px-3 py-2.5">
        <p className="break-words text-[13px] font-medium text-text">
          {o.ename}
          {o.evalue && <span className="font-normal text-muted">: {plain(o.evalue)}</span>}
        </p>
        {trace && (
          <details className="mt-1.5" open={trace.length < 2500}>
            <summary className="cursor-pointer text-[12px] text-faint hover:text-text">Details</summary>
            <Text value={trace} className="mt-1.5" />
          </details>
        )}
      </div>
    );
  }
  return <Result data={o.data} />;
}

function Result({ data }: { data: Record<string, unknown> }) {
  const form = bestForm(data);
  const value = form ? data[form] : null;
  const table = useMemo(() => (form === TABLE ? readTable(value) : null), [form, value]);
  const alt = text(data["text/plain"]).slice(0, 200) || "Result";
  if (table) return <TableResult table={table} />;
  switch (form) {
    case PLOTLY:
      return <Isolated figure={value} title="Plotly chart" />;
    case "text/html":
      return <Isolated html={text(value)} title="HTML result" />;
    case "image/svg+xml":
      return <Picture src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text(value))}`} alt={alt} />;
    case "image/png":
    case "image/jpeg":
    case "image/gif":
      return <Picture src={`data:${form};base64,${text(value).replace(/\s/g, "")}`} alt={alt} />;
    case "text/markdown":
      return <Markdown source={text(value)} />;
    case null:
      return <p className="text-[12.5px] text-faint">This kind of result can&apos;t be shown here: {Object.keys(data).join(", ") || "it is empty"}.</p>;
    default:
      return <Text value={text(value)} />;
  }
}

function Text({ value, className }: { value: string; className?: string }) {
  const [all, setAll] = useState(false);
  const clean = plain(value);
  const cut = !all && clean.length > LONG;
  return (
    <div className={cn("min-w-0", className)}>
      <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap break-words font-mono text-[12.5px] leading-[1.6] text-text [overflow-wrap:anywhere]" tabIndex={clean.length > 1500 ? 0 : undefined}>
        {cut ? clean.slice(0, LONG) : clean}
      </pre>
      {cut && (
        <button type="button" onClick={() => setAll(true)} className="mt-1 text-[12px] text-highlight hover:underline">
          Show all {clean.length.toLocaleString()} characters
        </button>
      )}
    </div>
  );
}

// White behind charts: matplotlib draws black text, which disappears on the dark theme.
const Picture = ({ src, alt }: { src: string; alt: string }) => (
  // eslint-disable-next-line @next/next/no-img-element -- a data URL from the result
  <img src={src} alt={alt} className="h-auto max-w-full self-start rounded-lg bg-white" />
);

function TableResult({ table }: { table: Table }) {
  const cutRows = table.rows.length < table.total;
  const cutColumns = table.columns.length < table.totalColumns;
  const result = useMemo(() => ({ columns: table.columns, rows: table.rows, row_count: table.total, truncated: cutRows, elapsed_ms: 0 }), [table, cutRows]);
  return (
    <div className="min-w-0">
      {table.rows.length ? <ResultsGrid result={result} view="rows" fit /> : <p className="text-[13px] text-muted">No rows. Columns: {table.columns.join(", ")}</p>}
      <p className="mt-1.5 text-[12px] text-faint">
        {table.total.toLocaleString()} rows × {table.totalColumns.toLocaleString()} columns
        {(cutRows || cutColumns) && `. Showing the first ${[cutRows && `${table.rows.length} rows`, cutColumns && `${table.columns.length} columns`].filter(Boolean).join(" and ")}.`}
      </p>
    </div>
  );
}

/** HTML and Plotly results, in a frame that can't reach the app or the network (public/ml-runtime/output.html). */
function Isolated({ html, figure, title }: { html?: string; figure?: unknown; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(figure ? 420 : 40);
  useEffect(() => {
    const send = () => {
      const el = frame.current;
      if (!el) return;
      const cs = getComputedStyle(el);
      const theme = { text: cs.color, line: cs.getPropertyValue("--line").trim(), scheme: document.documentElement.classList.contains("light") ? "light" : "dark" };
      el.contentWindow?.postMessage(figure ? { figure, theme } : { html, theme }, "*");
    };
    const onMessage = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      if (e.data?.msg_type === "ready") send();
      else if (e.data?.msg_type === "height" && Number.isFinite(e.data.height)) setHeight(Math.max(24, Math.min(900, e.data.height + 2)));
    };
    window.addEventListener("message", onMessage);
    send(); // the frame may be ready already, when only the result changed
    const observer = new MutationObserver(send);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      window.removeEventListener("message", onMessage);
      observer.disconnect();
    };
  }, [html, figure]);
  return <iframe ref={frame} src="/ml-runtime/output.html" sandbox="allow-scripts" title={title} style={{ height }} className="w-full border-0 bg-transparent text-text" />;
}
