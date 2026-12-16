import { Key, SectionHead } from "@/components/marketing/section-head";

/**
 * Homepage: the AI that ships today. Every item is a feature in the app now (Ask, Why, forecasts,
 * unusual-value checks, the AI Data Engineer, AI SQL help), and none of them guesses: each answer is checked
 * against the workspace's own tables, and the AI only sees what the person asking may see.
 *
 * Each card carries a small drawing of the feature itself, built from the sample workspace (Acme Retail):
 * its captions ("Brass lamp leads with 31% of total amount", "Total amount up 25% in Nov 2026") and its
 * pipeline's real step names. No icons, no glows; charts are unlabelled where the sample has no figure.
 */

function AskVisual() {
  const bars = [100, 72, 58, 47, 39, 30];
  return (
    <div className="v-ask" aria-hidden>
      <div className="v-ask__q">
        <span className="v-ask__prompt">Which product leads revenue?</span>
        <span className="v-kbd">↵</span>
      </div>
      <div className="v-ask__checks">
        <span>✓ product</span>
        <span>✓ amount</span>
        <span>✓ date range</span>
      </div>
      <p className="v-ask__head">Brass lamp leads with 31% of total amount</p>
      <div className="v-ask__bars">
        {bars.map((w, i) => (
          <span key={i} className={i === 0 ? "v-bar v-bar--acc" : "v-bar"} style={{ "--w": `${w}%`, "--i": i } as React.CSSProperties} />
        ))}
      </div>
      <div className="v-ask__axis">
        <span>Brass lamp</span>
        <span>Teak tray</span>
      </div>
    </div>
  );
}

function WhyVisual() {
  // A bridge from last month to this month: each segment's share of the change.
  const steps = [
    { label: "Oct", h: 62, base: 0, kind: "total" },
    { label: "South", h: 12, base: 62, kind: "up" },
    { label: "North", h: 6, base: 74, kind: "up" },
    { label: "East", h: 3, base: 77, kind: "down" },
    { label: "West", h: 1, base: 77, kind: "up" },
    { label: "Nov", h: 78, base: 0, kind: "total" },
  ];
  return (
    <div className="v-why" aria-hidden>
      <p className="v-cap">Total amount up 25% in Nov 2026</p>
      <svg viewBox="0 0 300 150" className="v-svg">
        <line x1="0" y1="130" x2="300" y2="130" className="v-rule" />
        {steps.map((s, i) => {
          const x = 12 + i * 48;
          const y = 130 - (s.base + s.h) * 1.4;
          return (
            <g key={s.label}>
              <rect
                x={x}
                y={y}
                width={30}
                height={s.h * 1.4}
                rx={2}
                className={s.kind === "total" ? "v-fill-ink" : s.kind === "up" ? "v-fill-acc" : "v-fill-faint"}
              />
              <text x={x + 15} y={146} textAnchor="middle" className="v-label">
                {s.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function ForecastVisual() {
  return (
    <div className="v-chart" aria-hidden>
      <svg viewBox="0 0 300 150" className="v-svg">
        <line x1="0" y1="130" x2="300" y2="130" className="v-rule" />
        <path d="M170,78 C200,70 230,58 290,44 L290,86 C230,94 200,98 170,90 Z" className="v-band" />
        <path className="v-line v-draw" d="M10,112 C30,108 40,96 60,100 C80,104 95,86 115,84 C130,82 140,58 150,90 C160,84 165,82 170,84" />
        <path className="v-line v-line--dash" d="M170,84 C200,80 230,72 290,64" />
        <line x1="170" y1="20" x2="170" y2="130" className="v-rule v-rule--dash" />
        <circle cx="150" cy="90" r="9" className="v-flag-ring" />
        <circle cx="150" cy="90" r="3.5" className="v-fill-acc" />
        <text x="174" y="30" className="v-label">Forecast</text>
        <text x="8" y="30" className="v-label">Actual</text>
      </svg>
    </div>
  );
}

function UnusualVisual() {
  const rows = [
    { rule: "Not empty", col: "order_id", ok: true },
    { rule: "Unique", col: "order_id", ok: true },
    { rule: "Unusual change", col: "amount", ok: false },
  ];
  return (
    <div className="v-checks" aria-hidden>
      {rows.map((r) => (
        <div key={r.rule} className={r.ok ? "v-check" : "v-check v-check--warn"}>
          <span className="v-check__dot" />
          <span className="v-check__rule">{r.rule}</span>
          <code className="v-check__col">{r.col}</code>
          <span className="v-check__state">{r.ok ? "Passed" : "Warned"}</span>
        </div>
      ))}
      <svg viewBox="0 0 300 54" className="v-svg v-spark">
        <rect x="0" y="16" width="300" height="22" className="v-band" />
        <polyline className="v-line" points="0,28 30,26 60,30 90,25 120,29 150,27 180,30 210,26 240,28 262,6 280,27 300,28" />
        <circle cx="262" cy="6" r="3.5" className="v-fill-acc" />
      </svg>
    </div>
  );
}

function PipelineVisual() {
  const steps = ["Read orders", "Remove duplicates", "Filter", "Quality gate", "Daily revenue", "Gold table"];
  return (
    <div className="v-pipe" aria-hidden>
      <div className="v-pipe__ask">
        <span className="v-pipe__who">You</span>
        <span>Daily revenue by region, without test orders</span>
      </div>
      <ol className="v-pipe__flow">
        {steps.map((s, i) => (
          <li key={s} className={i === steps.length - 1 ? "v-node v-node--gold" : "v-node"} style={{ "--i": i } as React.CSSProperties}>
            <span className="v-node__n">{String(i + 1).padStart(2, "0")}</span>
            {s}
          </li>
        ))}
      </ol>
      <div className="v-pipe__foot">
        <span className="v-tag">Draft · not saved</span>
        <span>Test run passed</span>
        <span className="v-pipe__approve">Approve</span>
      </div>
    </div>
  );
}

function SqlVisual() {
  return (
    <pre className="v-sql" aria-hidden>
      <span className="v-sql__err">column &quot;ammount&quot; does not exist</span>
      {"\n"}
      <span className="v-k">select</span> region, <span className="v-del">sum(ammount)</span>
      {"\n"}
      {"       "}
      <span className="v-add">sum(amount)</span> <span className="v-k">as</span> revenue
      {"\n"}
      <span className="v-k">from</span> gold.daily_revenue
      {"\n"}
      <span className="v-k">group by</span> region;
      {"\n"}
      <span className="v-sql__fix">Fixed: amount, not ammount</span>
    </pre>
  );
}

const CARDS: { title: string; text: string; visual: React.ReactNode; size: "wide" | "third" | "full" }[] = [
  {
    title: "Ask in plain English",
    text: "Type a question and get a chart with a one-line answer. Vyuham checks every column, filter and date against your tables before it runs the query.",
    visual: <AskVisual />,
    size: "wide",
  },
  {
    title: "Find out why it changed",
    text: "When a number moves, the Why panel shows which segments drove the change, so you don't have to slice it by hand.",
    visual: <WhyVisual />,
    size: "third",
  },
  {
    title: "See where it is heading",
    text: "Line charts on a dashboard can show a forecast next to the actuals, and flag points that are out of the ordinary.",
    visual: <ForecastVisual />,
    size: "third",
  },
  {
    title: "Catch unusual changes",
    text: "Your quality checks run each time a dataset refreshes. Add the Unusual change rule and Vyuham warns you when a value jumps or drops outside its normal range.",
    visual: <UnusualVisual />,
    size: "third",
  },
  {
    title: "Write and fix SQL with AI",
    text: "In the SQL Workbench, AI writes a query from a question, explains one, fixes an error or suggests a faster version.",
    visual: <SqlVisual />,
    size: "third",
  },
  {
    title: "Describe a pipeline, get a draft",
    text: "Tell the AI Data Engineer what table you need. It drafts the pipeline on the canvas and test-runs it. Nothing is saved until you approve it.",
    visual: <PipelineVisual />,
    size: "full",
  },
];

export function IntelligenceSection() {
  return (
    <section id="intelligence" aria-labelledby="intelligence-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <SectionHead
          id="intelligence-title"
          label="AI & Machine Learning"
          body="Every answer is checked against your tables. The AI sees only the datasets and columns the person asking is allowed to see, never the values in masked columns, and every AI request is logged."
        >
          AI that works on <Key>your own data</Key>
        </SectionHead>
        <ul className="s-bento" data-animate data-stagger>
          {CARDS.map(({ title, text, visual, size }) => (
            <li key={title} className={`s-bento__card s-bento__card--${size}`}>
              <div className="s-bento__vis">{visual}</div>
              <div className="s-bento__copy">
                <h3 className="s-bento__title">{title}</h3>
                <p className="s-bento__text">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
