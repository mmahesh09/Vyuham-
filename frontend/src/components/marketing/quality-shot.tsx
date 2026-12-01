import { StatCard, StatCardGroup } from "@/components/ui/stat-card";

/** Sample checks on orders_clean, as the Data quality screen lists them. */
const CHECKS = [
  { rule: "customer_id is not null", result: "9 rows dropped", state: "warn" },
  { rule: "amount is between 0 and 5,00,000", result: "Pass", state: "pass" },
  { rule: "order_id is unique", result: "Pass", state: "pass" },
  { rule: "Gate: block the Gold write on failure", result: "Armed", state: "gate" },
] as const;

const DOT = { pass: "bg-[#34b37a]", warn: "bg-highlight", gate: "bg-primary" } as const;

/** The data-quality figure: a score with its trend, drift, and the checks behind them. Sample data. */
export function QualityShot() {
  return (
    <div className="flex flex-col gap-3 rounded-[10px] border border-line-strong bg-bg-alt p-4 sm:p-5">
      <div className="flex items-center justify-between font-mono text-[12px] text-faint">
        <span className="text-text">orders_clean</span>
        <span>Silver · checked 14 min ago</span>
      </div>
      <StatCardGroup>
        <StatCard
          label="Quality score"
          value={0.984}
          format="percent"
          delta={{ value: 0.012, label: "vs last week" }}
          trend={[0.95, 0.952, 0.961, 0.958, 0.97, 0.968, 0.975, 0.979, 0.984]}
        />
        <StatCard label="Checks passing" value="41 / 42" hint="One warning, no failures." />
        <StatCard label="Drift" value="In range" hint="Row count and nulls against the last 30 runs." />
      </StatCardGroup>
      <ul className="overflow-hidden rounded-[8px] border border-line">
        {CHECKS.map((c) => (
          <li key={c.rule} className="flex items-center justify-between gap-4 border-t border-line px-4 py-3 first:border-t-0">
            <span className="flex min-w-0 items-center gap-3">
              <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${DOT[c.state]}`} />
              <span className="truncate font-mono text-[12.5px] text-text">{c.rule}</span>
            </span>
            <span className="shrink-0 text-[12.5px] text-muted">{c.result}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
