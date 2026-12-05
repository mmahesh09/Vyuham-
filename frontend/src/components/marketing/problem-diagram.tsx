import { ArrowRight } from "lucide-react";

const TOOLS = ["Spreadsheet", "Script", "Pipeline tool", "BI tool"];

/**
 * The problem, drawn: four tools that each keep their own copy and their own access rules,
 * next to one workspace with one copy and one set of rules. Static; it fades in with the page's reveal.
 */
export function ProblemDiagram() {
  return (
    <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-10" data-animate>
      <figure className="flex flex-col gap-3">
        <figcaption className="font-mono text-[12px] uppercase tracking-[0.12em] text-faint">Today</figcaption>
        <ol className="flex flex-col gap-2">
          {TOOLS.map((tool, i) => (
            <li key={tool} className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3">
              <span className="font-mono text-[12px] text-faint">{i + 1}</span>
              <span className="flex-1 text-[15px] text-muted">{tool}</span>
              <span className="rounded-md border border-dashed border-line-strong px-2 py-0.5 font-mono text-[11.5px] text-faint">copy {i + 1}</span>
              <span className="rounded-md border border-dashed border-line-strong px-2 py-0.5 font-mono text-[11.5px] text-faint">own rules</span>
            </li>
          ))}
        </ol>
      </figure>

      <ArrowRight className="mx-auto size-5 rotate-90 text-faint lg:rotate-0" aria-hidden />

      <figure className="flex flex-col gap-3">
        <figcaption className="font-mono text-[12px] uppercase tracking-[0.12em] text-primary">With Vyuham</figcaption>
        <div className="flex flex-col gap-4 rounded-xl border border-line-strong bg-surface p-5 shadow-[inset_0_1px_0_rgb(255_255_255/0.05)]">
          <ul className="grid grid-cols-2 gap-2 text-[14px] text-text">
            {["Pipelines", "SQL Workbench", "Ask", "Dashboards"].map((t) => (
              <li key={t} className="rounded-md border border-line bg-bg px-3 py-2">
                {t}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <span className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[12px] text-text">one copy</span>
            <span className="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[12px] text-text">one set of rules</span>
          </div>
        </div>
      </figure>
    </div>
  );
}
