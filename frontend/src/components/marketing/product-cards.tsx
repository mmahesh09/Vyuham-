import { Code2, Plus, Search, ShieldCheck } from "lucide-react";

import { card, well } from "@/components/marketing/tokens";

/* Small, static pictures of the product for the marketing pages. All figures are sample data. */

const MONTHS: [string, number][] = [
  ["Jun", 28.1],
  ["Jul", 30.4],
  ["Aug", 29.2],
  ["Sep", 33.8],
  ["Oct", 36.1],
  ["Nov", 42.6],
];
const MAX = 45;

/** The product's core moment: a plain-English question, the one-line answer and its chart. */
export function AnswerCard({ className = "" }: { className?: string }) {
  return (
    <div className={`${card} overflow-hidden shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ${className}`}>
      <div className="flex h-10 items-center gap-1.5 border-b border-line px-4 text-[12.5px] text-faint">
        <span className="size-1.5 rounded-full bg-line-strong" />
        <span className="size-1.5 rounded-full bg-line-strong" />
        <span className="size-1.5 rounded-full bg-line-strong" />
        <span className="ml-2.5 truncate">Acme Retail / Dashboards / Sales</span>
      </div>
      <div className="flex flex-col gap-6 p-6 sm:p-8">
        <div className="flex h-11 items-center gap-2.5 rounded-lg border border-primary/30 bg-bg px-3.5">
          <Search className="size-4 shrink-0 text-faint" aria-hidden />
          <span className="text-[15px] text-text">
            Revenue by month
            <span className="ml-0.5 inline-block h-4 w-px translate-y-0.5 bg-primary" aria-hidden />
          </span>
          <kbd className="ml-auto rounded border border-line-strong px-1.5 py-0.5 font-mono text-[11px] text-faint">Enter</kbd>
        </div>
        <div>
          <p className="font-display text-[clamp(19px,2vw,24px)] font-medium leading-snug tracking-[-0.02em] text-text">
            Revenue grew 18% in November, to ₹42.6L, the highest month this year.
          </p>
          <p className="mt-2 text-[13px] text-faint">From sales.orders_clean · 6 months · sample data</p>
        </div>
        <div>
          <div className="grid h-[clamp(120px,13vw,168px)] grid-cols-6 items-end gap-3 border-b border-line sm:gap-5" aria-hidden>
            {MONTHS.map(([m, v], i) => {
              const last = i === MONTHS.length - 1;
              return (
                <div key={m} className="flex h-full flex-col justify-end gap-2">
                  <span className={`text-center font-mono ${last ? "text-[12.5px] text-text" : "text-[11px] text-faint"}`}>{v}</span>
                  <div
                    className={`rounded-t-[4px] ${
                      last
                        ? "bg-primary shadow-[0_0_28px_-4px_color-mix(in_srgb,var(--primary)_70%,transparent)]"
                        : "bg-gradient-to-b from-line-strong to-line-strong/25"
                    }`}
                    style={{ height: `${Math.round((v / MAX) * 80)}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2.5 grid grid-cols-6 gap-3 sm:gap-5" aria-hidden>
            {MONTHS.map(([m]) => (
              <span key={m} className="text-center text-[11.5px] text-faint">
                {m}
              </span>
            ))}
          </div>
          <p className="sr-only">Revenue in lakh rupees: {MONTHS.map(([m, v]) => `${m} ${v}`).join(", ")}.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12px] text-muted">
            <Code2 className="size-3.5" aria-hidden />
            See the SQL
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12px] text-muted">
            <Plus className="size-3.5" aria-hidden />
            Pin to dashboard
          </span>
        </div>
      </div>
    </div>
  );
}

const STEPS: { name: string; time: string; state: "done" | "gate" | "next" }[] = [
  { name: "Load orders", time: "1m 02s", state: "done" },
  { name: "Clean", time: "2m 40s", state: "done" },
  { name: "Quality gate", time: "waiting", state: "gate" },
  { name: "Publish", time: "—", state: "next" },
];

/** A pipeline run, step by step, held at its quality gate. */
export function PipelineSteps() {
  return (
    <ol className="flex flex-col gap-2" aria-label="A sample pipeline run">
      {STEPS.map((s) => (
        <li
          key={s.name}
          className={`flex items-center gap-2.5 rounded-lg border bg-bg px-3 py-2.5 text-[13px] ${s.state === "gate" ? "border-primary" : "border-line-strong"}`}
        >
          <span
            className={`size-[7px] shrink-0 rounded-full ${s.state === "done" ? "bg-success" : s.state === "gate" ? "bg-primary" : "bg-line-strong"}`}
            aria-hidden
          />
          {s.name}
          <span className="ml-auto font-mono text-[12px] text-faint">{s.time}</span>
        </li>
      ))}
    </ol>
  );
}

const K = ({ children }: { children: React.ReactNode }) => <span className="text-primary">{children}</span>;

/** A query in the SQL Workbench, saved as a dynamic table. */
export function SqlSnippet() {
  return (
    <div className="flex flex-col gap-2">
      <pre className={`${well} overflow-x-auto p-4 font-mono text-[13px] leading-[1.7] text-muted`}>
        <K>select</K> date_trunc(&apos;month&apos;, ordered_at) <K>as</K> month,{"\n"}       sum(amount) <K>as</K> revenue{"\n"}
        <K>from</K> sales.orders_clean{"\n"}
        <K>group by</K> 1 <K>order by</K> 1;
      </pre>
      <p className="flex flex-wrap gap-x-4 gap-y-1 px-1 font-mono text-[12px] text-faint">
        <span>6 rows</span>
        <span>38 ms</span>
        <span>Saved as a dynamic table · daily 06:00</span>
      </p>
    </div>
  );
}

const MASKED = [
  ["Asha Rao", "a•••@gmail.com", "+91 ••••• ••210"],
  ["Vikram N", "v•••@acme.in", "+91 ••••• ••884"],
  ["Meera K", "m•••@outlook.com", "+91 ••••• ••031"],
];

/** A customer table as an analyst sees it: emails and phone numbers masked. */
export function MaskedTable() {
  return (
    <div className="flex flex-col gap-2">
      <div className={`${well} overflow-x-auto`}>
        <table className="w-full min-w-[360px] font-mono text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-left text-faint">
              <th className="px-3.5 py-2 font-normal">customer</th>
              <th className="px-3.5 py-2 font-normal">email</th>
              <th className="px-3.5 py-2 font-normal">phone</th>
            </tr>
          </thead>
          <tbody>
            {MASKED.map((r) => (
              <tr key={r[0]} className="border-b border-line last:border-0">
                {r.map((c) => (
                  <td key={c} className="whitespace-nowrap px-3.5 py-2 text-muted">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="flex items-center gap-2 px-1 text-[12.5px] text-faint">
        <ShieldCheck className="size-3.5 text-primary" aria-hidden />
        Masked for the Analyst role · owners see full values
      </p>
    </div>
  );
}
