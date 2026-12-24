import { Code2, FileSpreadsheet, LayoutDashboard, Link2 } from "lucide-react";

import DotField from "@/components/kokonutui/dot-field";
import { Seen } from "@/components/marketing/apple-ask";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";

import "./apple-extras.css";

/** The page's one-sentence summary. Each step ends in a small drawing of itself, set in the line like a word. */
const STEPS = [
  { text: "Connect the databases you already run.", pill: "db" },
  { text: "Clean the rows.", pill: "rows" },
  { text: "Ask a question.", pill: "ask" },
  { text: "See how the answer was worked out.", pill: "bars" },
] as const;

function Pill({ kind }: { kind: (typeof STEPS)[number]["pill"] }) {
  if (kind === "db")
    return DATABASE_LOGOS.filter((l) => ["PostgreSQL", "MySQL", "MariaDB"].includes(l.name)).map((l) => (
      <svg key={l.name} viewBox="0 0 24 24">
        <path d={l.path} fill={l.darkColor ?? l.color} />
      </svg>
    ));
  return [0, 1, 2, 3].slice(kind === "bars" ? 0 : 1).map((n) => <b key={n} />);
}

export function Statement() {
  let i = 0;
  return (
    <section aria-label="What Vyuham does" className="a-sec a-soft a-dots">
      <DotField className="a-dots__field">
      <p className="a-fill">
        {STEPS.map(({ text, pill }) => {
          const words = text.split(" ").map((w) => (
            <span key={w} style={{ "--i": i++ } as React.CSSProperties}>
              {w}{" "}
            </span>
          ));
          const last = words.pop();
          return [
            ...words,
            // The drawing never wraps away from the word it follows
            <span key={pill} className="a-pill-hold">
              {last}
              <i className={`a-pill a-pill--${pill}`} style={{ "--i": i } as React.CSSProperties} aria-hidden>
                <Pill kind={pill} />
              </i>
            </span>,
            " ",
          ];
        })}
      </p>
      </DotField>
    </section>
  );
}

/** The four places the section names, each showing the same masked value (first letter and domain, as in RoleTable). */
const PLACES = [
  { icon: Code2, name: "Query" },
  { icon: LayoutDashboard, name: "Dashboard" },
  { icon: FileSpreadsheet, name: "Export" },
  { icon: Link2, name: "Shared link" },
];
const MASKED = ["a•••@gmail.com", "v•••@acme.in", "m•••@outlook.com"];

export function MaskEverywhere() {
  return (
    <Seen className="a-every" label="The same masked emails in a query, a dashboard, an export and a shared link.">
      <svg className="a-every__lines" viewBox="0 0 1000 120" preserveAspectRatio="none">
        {PLACES.map((p, i) => (
          <path key={p.name} d={`M500 0C500 80 ${125 + i * 250} 40 ${125 + i * 250} 120`} />
        ))}
      </svg>
      <ul>
        {PLACES.map(({ icon: Icon, name }, i) => (
          <li key={name} style={{ "--i": i } as React.CSSProperties}>
            <p>
              <Icon strokeWidth={1.6} /> {name}
            </p>
            {MASKED.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </li>
        ))}
      </ul>
    </Seen>
  );
}

/** What a workspace holds, drawn small. `a` is ink, `b` the accent, `c` a quiet fill. */
const KEEP = [
  { name: "Quality checks", art: <><path className="c" d="M0 34C50 26 100 40 200 28V66C120 74 60 60 0 70Z" /><path className="a" d="M0 52L24 46L48 56L72 48L96 54L120 46L140 10L160 50L200 48" /><circle className="b" cx={140} cy={10} r={6} /></> },
  { name: "Forecasts", art: <><path className="c" d="M120 40L200 6V60Z" /><path className="a" d="M0 78C40 74 60 62 80 58S108 46 120 40" /><path className="b line" strokeDasharray="2 9" d="M120 40L200 32" /></> },
  { name: "Pipelines", art: <><path className="b line" d="M20 45H180" />{[2, 58, 114].map((x) => <rect key={x} className="ink" x={x} y={27} width={36} height={36} rx={11} />)}<rect className="b" x={164} y={27} width={36} height={36} rx={11} /></> },
  { name: "Dashboards", art: <>{[28, 46, 38, 60, 86].map((h, i) => <rect key={h} className={i === 4 ? "b" : "ink"} x={i * 42} y={90 - h} width={32} height={h} rx={7} />)}</> },
  { name: "Answers", art: <><rect className="b" width={150} height={36} rx={18} /><rect className="c" x={40} y={48} width={160} height={42} rx={18} /><path className="a" d="M60 69H160" /></> },
  { name: "Gold tables", art: <>{[0, 24, 48, 72].map((y, i) => <g key={y} className={i ? "c" : "b"}><rect y={y} width={92} height={18} rx={5} /><rect x={98} y={y} width={48} height={18} rx={5} /><rect x={152} y={y} width={48} height={18} rx={5} /></g>)}</> },
  { name: "SQL", art: <><path className="b line" d="M4 12H50M4 45H40M4 78H56" /><path className="a" d="M66 12H140M56 45H180M72 78H120" /></> },
];

export function KeepVisual() {
  return (
    <div className="a-keep" role="img" aria-label="What you build and keep: quality checks, forecasts, pipelines, dashboards, answers, Gold tables and SQL.">
      <div>
        {KEEP.map((k) => (
          <figure key={k.name}>
            <svg viewBox="0 0 200 90">{k.art}</svg>
            <figcaption>{k.name}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
