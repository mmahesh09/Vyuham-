import { ArrowRight, ShieldCheck } from "lucide-react";

/** The platform as one flow, left to right: where data comes from, who shapes it, where it lands, who reads it. */
const STAGES = [
  {
    step: "Connect",
    name: "Your sources",
    tags: ["Excel", "CSV", "PostgreSQL", "MySQL"],
    text: "Read-only connections. Only the tables you pick are copied in, and they refresh hourly or daily.",
  },
  {
    step: "Build",
    name: "Kaveri",
    tags: ["Pipelines", "SQL", "Dynamic tables", "Quality checks"],
    text: "Clean, join and check the data on a schedule. A failed step shows its log and retries alone.",
  },
  {
    step: "Store",
    name: "One copy",
    tags: ["Bronze", "Silver", "Gold"],
    text: "Raw rows, cleaned rows and business tables, each a layer. Every tool reads the same tables.",
  },
  {
    step: "Ask",
    name: "Vyuham",
    tags: ["Plain English", "Dashboards", "Alerts", "Share links"],
    text: "Questions and dashboards read the Gold tables, so every number has one source.",
  },
] as const;

/** What three of its features do for a team: the feature, then the result. */
const SHIFTS = [
  ["Plain-English questions", "A one-line answer and the chart, worked out by a real query"],
  ["A log for every pipeline step", "Fix the step that failed and retry only that step"],
  ["Masking inside the query engine", "One rule covers queries, exports, share links and AI requests"],
] as const;

/**
 * How Vyuham solves it: the platform as a flow from sources to answers, with governance applied
 * across all of it, then three features with what each one does.
 */
export function SolutionFlow() {
  return (
    <div className="flex flex-col gap-16">
      <div>
        <ol data-animate data-stagger className="grid gap-px overflow-hidden rounded-[6px] border border-line bg-line lg:grid-cols-4">
          {STAGES.map((stage, i) => (
            <li key={stage.name} className="relative flex flex-col gap-5 bg-bg p-6 sm:p-7">
              <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
                <span>
                  <span className="text-highlight">{String(i + 1).padStart(2, "0")}</span> — {stage.step}
                </span>
                {i < STAGES.length - 1 && <ArrowRight className="size-3.5 max-lg:rotate-90" aria-hidden />}
              </div>
              <h3 className="text-[24px] font-semibold tracking-[-0.025em] text-white">{stage.name}</h3>
              <ul className="flex flex-wrap gap-1.5" aria-label={`${stage.name} includes`}>
                {stage.tags.map((tag) => (
                  <li key={tag} className="rounded-[4px] border border-line-strong px-2 py-0.5 font-mono text-[11.5px] text-muted">
                    {tag}
                  </li>
                ))}
              </ul>
              <p className="text-[15px] leading-relaxed text-muted">{stage.text}</p>
            </li>
          ))}
        </ol>
        <div
          data-animate
          className="mt-px flex flex-col gap-2 rounded-[6px] border border-primary/40 bg-primary/[0.06] px-6 py-4 sm:flex-row sm:items-center sm:gap-4"
        >
          <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-highlight">
            <ShieldCheck className="size-4" strokeWidth={1.75} aria-hidden /> Across every step
          </span>
          <p className="text-[15px] text-text">
            Sensitive-data scanning, masking, column access and an audit log, enforced inside the query engine.
          </p>
        </div>
      </div>

      <div data-animate className="grid gap-x-12 lg:grid-cols-12">
        <p className="mb-6 font-mono text-[11px] uppercase tracking-[0.08em] text-faint lg:col-span-3">What it does</p>
        <dl className="border-t border-line lg:col-span-9">
          {SHIFTS.map(([before, after]) => (
            <div key={before} className="grid gap-2 border-b border-line py-5 md:grid-cols-[1fr_24px_1fr] md:items-baseline md:gap-6">
              <dt className="text-[16px] text-muted">{before}</dt>
              <ArrowRight className="hidden size-4 self-center text-highlight md:block" aria-hidden />
              <dd className="text-[16px] font-semibold text-white">{after}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
