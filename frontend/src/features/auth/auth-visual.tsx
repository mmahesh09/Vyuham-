import { Check, Workflow } from "lucide-react";

/**
 * Right-hand panel of the auth screens (direction C): one plain promise and one real-looking piece of the
 * product, a pipeline run with its steps and timings, over the homepage's orange horizon. Static markup; no
 * client JS. Sample data.
 */

const STEPS = [
  ["Load orders from prod-postgres", "1m 02s"],
  ["Clean and dedupe", "2m 40s"],
  ["Mask email and phone", "8s"],
  ["Check: amount is not null", "3s"],
  ["Publish to sales.orders_clean", "21s"],
];

const SOURCES = ["Excel", "CSV", "PostgreSQL", "MySQL"];

export function AuthVisual({ className = "" }: { className?: string }) {
  return (
    <aside
      aria-hidden
      className={`relative isolate flex-col items-center justify-center gap-10 overflow-hidden border-line bg-bg px-[clamp(32px,5vw,72px)] py-16 lg:border-l ${className}`}
    >
      <div className="hero-aurora" />
      <div className="flex w-full max-w-[520px] flex-col gap-7">
        <p className="font-display text-[clamp(26px,2.4vw,32px)] font-bold leading-[1.15] tracking-[-0.035em] text-text">
          Every run shows its steps, its log and the rows it wrote.
        </p>

        <div className="overflow-hidden rounded-2xl border border-line bg-bg">
          <div className="flex items-center gap-2.5 border-b border-line px-[18px] py-3.5">
            <Workflow className="size-4 text-primary" />
            <span className="text-[14px] font-medium text-text">orders_clean</span>
            <span className="ml-auto inline-flex items-center gap-1.5 text-[12px] text-muted">
              <span className="size-[7px] rounded-full bg-success" />
              Succeeded in 4m 14s
            </span>
          </div>
          {STEPS.map(([step, time]) => (
            <div key={step} className="flex items-center gap-3 border-b border-line px-[18px] py-3 text-[13.5px] text-text">
              <Check className="size-[15px] shrink-0 text-success" />
              <span className="truncate">{step}</span>
              <span className="ml-auto font-mono text-[12.5px] text-faint">{time}</span>
            </div>
          ))}
          <p className="px-[18px] py-3 font-mono text-[12.5px] text-faint">412,906 rows · 0 failed checks · sample run</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="text-[13px] text-text/70">Works with</span>
          {SOURCES.map((s) => (
            <span key={s} className="text-[13px] font-medium text-text">
              {s}
            </span>
          ))}
        </div>
      </div>
    </aside>
  );
}
