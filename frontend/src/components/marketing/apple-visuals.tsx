import { CopyMinus, Database, Filter, ShieldCheck, Sigma, Table2 } from "lucide-react";

import { LogoMark } from "@/components/layout/logo";
import { Seen } from "@/components/marketing/apple-ask";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";

import "./apple-visuals.css";

/** The sample orders of the scroll story (apple-story.tsx), as the pipeline that cleans them. */
const NODES = [
  { icon: Database, name: "Read orders", rows: "8 rows" },
  { icon: CopyMinus, name: "Remove duplicates", rows: "7 rows" },
  { icon: Filter, name: "Paid only", rows: "6 rows" },
  { icon: ShieldCheck, name: "Quality gate", rows: "5 rows" },
  { icon: Sigma, name: "Daily revenue", rows: "3 totals" },
  { icon: Table2, name: "Gold table", rows: "Ready" },
];

export function PipelineVisual() {
  return (
    <Seen className="a-pipe" label="A pipeline: read 8 orders, remove duplicates, keep paid orders, stop bad rows at a quality gate, total by day, write a Gold table.">
      {NODES.map(({ icon: Icon, name, rows }, i) => (
        <div key={name} className="a-pipe__node" style={{ "--i": i } as React.CSSProperties}>
          <span className="a-pipe__icon">
            <Icon strokeWidth={1.6} />
          </span>
          <b>{name}</b>
          <span>{rows}</span>
        </div>
      ))}
    </Seen>
  );
}

export function ForecastVisual() {
  return (
    <Seen className="a-chart" label="A revenue line for 12 months, continued as a dashed forecast for the next 6 months inside its expected range.">
      <svg viewBox="0 0 720 300">
        <g className="a-chart__grid">
          <path d="M0 60H720M0 140H720M0 220H720" />
        </g>
        <path className="a-chart__late" fill="#f76b15" fillOpacity={0.16} d="M452 122C500 118 560 70 720 18V130C600 140 520 152 452 122Z" />
        <path className="a-chart__draw" pathLength={1} d="M0 236C40 230 70 231 100 228C130 224 140 200 170 199C200 199 210 203 235 194C270 184 290 180 315 162C340 150 370 168 400 158C425 148 440 134 452 122" />
        <path className="a-chart__late a-chart__dash" d="M452 122C480 128 520 116 560 104C620 88 670 78 720 68" />
        <circle className="a-chart__late" cx={452} cy={122} r={7} fill="#f76b15" />
      </svg>
      <p>
        <span>Dec 2025</span>
        <span>Nov 2026</span>
        <span className="is-key">Forecast</span>
      </p>
    </Seen>
  );
}

export function WhyVisual() {
  return (
    <Seen className="a-why" label="Revenue rose 25% from October to November 2026. Paid orders account for 95% of the change, refunded orders for 5%.">
      <p className="a-why__big">+25%</p>
      <p className="a-why__when">October to November 2026</p>
      {[
        ["Paid", "+209.7K", 95],
        ["Refunded", "+10.7K", 5],
      ].map(([name, value, share]) => (
        <div key={name} className="a-why__row" style={{ "--w": `${share}%` } as React.CSSProperties}>
          <span>{name}</span>
          <span>{value}</span>
          <i />
        </div>
      ))}
    </Seen>
  );
}

/** Each line of the query, split so words between backticks take the accent. */
const SQL = ["`select` region,", "  date_trunc('month', ordered_at) `as` month,", "  sum(amount) `as` revenue", "`from` orders", "`where` status = 'paid'", "`group by` 1, 2"];

export function SqlVisual() {
  return (
    <Seen className="a-sql" label="The question “Paid revenue by region and month” and the SQL query written for it.">
      <p className="a-sql__ask">Paid revenue by region and month</p>
      <pre>
        {SQL.map((l, i) => (
          <code key={l} style={{ "--i": i } as React.CSSProperties}>
            {l.split("`").map((part, j) => (j % 2 ? <b key={j}>{part}</b> : part))}
          </code>
        ))}
      </pre>
    </Seen>
  );
}

export function QualityVisual() {
  return (
    <Seen className="a-chart a-chart--quality" label="A daily total moving inside its usual range, with one day far above it marked as unusual.">
      <svg viewBox="0 0 720 300">
        <path fill="#f5f5f7" fillOpacity={0.1} d="M0 150C120 130 220 160 340 140C460 122 580 146 720 118V212C580 240 460 214 340 232C220 250 120 222 0 242Z" />
        <path className="a-chart__draw" pathLength={1} d="M0 200L40 186L80 206L120 178L160 196L200 184L240 210L280 180L320 194L360 172L400 190L440 176L480 192L520 48L560 180L600 168L640 188L680 160L720 172" />
        <circle className="a-chart__late a-chart__flag" cx={520} cy={48} r={11} />
        <text className="a-chart__late" x={500} y={44} textAnchor="end">
          Unusual change
        </text>
      </svg>
      <p>
        <span className="is-range">Usual range</span>
      </p>
    </Seen>
  );
}

const ENGINES = ["PostgreSQL", "MySQL", "MariaDB", "SQL Server", "Amazon Redshift"];

/** The five databases, each feeding down into Vyuham. The lines stretch with the row, so they always start under a name. */
export function DatabasesVisual() {
  return (
    <div className="a-feed">
      <ul>
        {ENGINES.map((name) => {
          const logo = DATABASE_LOGOS.find((l) => l.name === name);
          return (
            <li key={name}>
              <span>{logo ? <svg viewBox="0 0 24 24" aria-hidden><path d={logo.path} fill={logo.darkColor ?? logo.color} /></svg> : <Database strokeWidth={1.6} aria-hidden />}</span>
              {name}
            </li>
          );
        })}
      </ul>
      <svg className="a-feed__lines" viewBox="0 0 1000 200" preserveAspectRatio="none" aria-hidden>
        {ENGINES.map((name, i) => {
          const d = `M${100 + i * 200} 0C${100 + i * 200} 120 500 70 500 200`;
          return (
            <g key={name}>
              <path d={d} />
              <path className="a-feed__flow" d={d} style={{ "--i": i } as React.CSSProperties} />
            </g>
          );
        })}
      </svg>
      <div className="a-feed__mark">
        <LogoMark className="size-16" />
      </div>
    </div>
  );
}
