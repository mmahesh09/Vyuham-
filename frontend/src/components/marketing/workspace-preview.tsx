import {
  Cable,
  Check,
  ChevronDown,
  Code2,
  Database,
  House,
  LayoutDashboard,
  Play,
  RefreshCcwDot,
  Search,
  ShieldCheck,
  Table2,
  Workflow,
} from "lucide-react";

/*
 * The hero's product picture: a Vyuham workspace drawn with the site tokens at the app's density,
 * in the app's dark theme.
 * One sample story runs through every pane: orders → orders_clean → revenue by region.
 * Orders per region add up to the 5,380 rows in orders_clean; averages are computed, not typed.
 */

const RESULTS = [
  { region: "South", orders: 1612, revenue: 4_941_780 },
  { region: "West", orders: 1284, revenue: 4_108_800 },
  { region: "North", orders: 1103, revenue: 3_197_597 },
  { region: "East", orders: 748, revenue: 2_013_616 },
  { region: "Central", orders: 421, revenue: 1_102_178 },
  { region: "Northeast", orders: 212, revenue: 515_160 },
];
const MAX_REVENUE = Math.max(...RESULTS.map((r) => r.revenue));
const inr = new Intl.NumberFormat("en-IN");

const NAV = [
  { label: "Overview", icon: House },
  { label: "Datasets", icon: Database },
  { label: "Connections", icon: Cable },
  { label: "SQL Workbench", icon: Code2, active: true },
  { label: "Pipelines", icon: Workflow },
  { label: "Dynamic tables", icon: RefreshCcwDot },
  { label: "Dashboards", icon: LayoutDashboard },
  { label: "Governance", icon: ShieldCheck },
];

const TABLES = [
  { name: "orders", rows: "5,412", layer: "bg-[#b27346]" },
  { name: "orders_clean", rows: "5,380", layer: "bg-[#9aa3ad]", open: true },
  { name: "customers", rows: "1,946", layer: "bg-[#9aa3ad]" },
  { name: "customer_revenue", rows: "1,946", layer: "bg-[#d0a43a]" },
];

const STEPS = [
  { name: "Read orders", kind: "Source", rows: "5,412" },
  { name: "Remove duplicates", kind: "Transform", rows: "5,380" },
  { name: "customer_id is not null", kind: "Quality check", rows: "5,371", note: "9 rows dropped" },
  { name: "Revenue by region", kind: "SQL", rows: "6" },
];

/** Syntax colours as the app's editor shows them. */
const K = ({ children }: { children: React.ReactNode }) => <span className="text-[#7ea6ff]">{children}</span>;
const F = ({ children }: { children: React.ReactNode }) => <span className="text-[#c9a2f5]">{children}</span>;
const P = ({ children }: { children: React.ReactNode }) => <span className="rounded-[3px] bg-[#e0a43a]/[0.12] px-0.5 text-[#ecbf6c]">{children}</span>;

const SQL_LINES: React.ReactNode[] = [
  <>
    <K>SELECT</K> region,
  </>,
  <>
    {"       "}<F>COUNT</F>(*) <K>AS</K> orders,
  </>,
  <>
    {"       "}<F>SUM</F>(amount) <K>AS</K> revenue,
  </>,
  <>
    {"       "}<F>ROUND</F>(<F>AVG</F>(amount)) <K>AS</K> avg_order
  </>,
  <>
    <K>FROM</K> orders_clean
  </>,
  <>
    <K>WHERE</K> ordered_at &gt;= <P>{"{{since}}"}</P>
  </>,
  <>
    <K>GROUP BY</K> region
  </>,
  <>
    <K>ORDER BY</K> revenue <K>DESC</K>;
  </>,
];

export function WorkspacePreview() {
  return (
    <figure
      role="img"
      aria-label="The Vyuham workspace: a SQL query over orders_clean with its results, a revenue chart, and the pipeline that builds the table. Sample data."
      className="overflow-hidden rounded-[12px] border border-line-strong/70 bg-surface text-left shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_48px_96px_-40px_rgb(0_0_0/0.9)]"
    >
      {/* Window bar */}
      <div className="flex h-9 items-center gap-3 border-b border-line bg-surface-2 px-3">
        <span className="flex gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="size-2.5 rounded-full bg-line-strong" />
          <span className="size-2.5 rounded-full bg-line-strong" />
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] text-faint">
          <span className="truncate">Analytics</span>
          <span aria-hidden>/</span>
          <span className="truncate text-muted">SQL Workbench</span>
        </span>
        <span className="hidden h-6 w-56 items-center gap-2 rounded-[5px] border border-line bg-surface px-2 text-[11.5px] text-faint sm:flex">
          <Search className="size-3" aria-hidden /> Search or ask…
          <span className="ml-auto rounded border border-line px-1 text-[10px]">⌘K</span>
        </span>
      </div>

      <div className="grid h-[440px] grid-cols-1 md:grid-cols-[184px_minmax(0,1fr)] lg:h-[480px] lg:grid-cols-[184px_minmax(0,1fr)_260px]">
        {/* Sidebar + schema */}
        <aside className="hidden flex-col border-r border-line bg-bg-alt md:flex" aria-hidden>
          <ul className="flex flex-col gap-px p-2">
            {NAV.map(({ label, icon: Icon, active }) => (
              <li
                key={label}
                className={
                  active
                    ? "relative flex h-7 items-center gap-2 rounded-[5px] bg-surface-2 px-2 text-[12px] font-medium text-text"
                    : "flex h-7 items-center gap-2 rounded-[5px] px-2 text-[12px] text-muted"
                }
              >
                {active && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary" />}
                <Icon className="size-3.5 text-faint" strokeWidth={1.75} />
                {label}
              </li>
            ))}
          </ul>
          <div className="mt-1 flex flex-1 flex-col border-t border-line p-2">
            <p className="flex h-6 items-center gap-1 px-1 text-[11px] font-medium text-faint">
              <ChevronDown className="size-3" /> Tables
            </p>
            {TABLES.map((t) => (
              <p
                key={t.name}
                className={`flex h-6 items-center gap-1.5 rounded-[4px] px-1.5 font-mono text-[11px] ${t.open ? "bg-primary/[0.14] text-text" : "text-muted"}`}
              >
                <Table2 className="size-3 shrink-0 text-faint" strokeWidth={1.75} />
                <span className="truncate">{t.name}</span>
                <span className={`ml-auto size-1.5 shrink-0 rounded-[1px] ${t.layer}`} />
              </p>
            ))}
          </div>
        </aside>

        {/* Editor + results */}
        <div className="flex min-w-0 flex-col">
          <div className="flex h-8 items-end gap-px border-b border-line bg-surface-2 px-2">
            <span className="flex h-7 items-center gap-1.5 rounded-t-[5px] border border-b-0 border-line bg-surface px-2.5 font-mono text-[11px] text-text">
              revenue_by_region.sql
            </span>
            <span className="flex h-7 items-center px-2.5 font-mono text-[11px] text-faint">churned_customers.sql</span>
          </div>
          <div className="flex h-9 items-center gap-2 border-b border-line px-3">
            <span className="flex h-6 items-center gap-1 rounded-[5px] bg-primary px-2 text-[11px] font-medium text-primary-foreground">
              <Play className="size-3 fill-current" aria-hidden /> Run
            </span>
            <span className="flex h-6 items-center gap-1 rounded-[5px] border border-line px-2 font-mono text-[11px] text-muted">
              since = <span className="text-text">2026-10-01</span>
            </span>
            <span className="ml-auto hidden text-[11px] text-faint sm:inline">DuckDB · read-only</span>
          </div>
          <pre className="flex-none overflow-hidden border-b border-line py-2 font-mono text-[11.5px] leading-[19px] text-text">
            {SQL_LINES.map((line, i) => (
              <span key={i} className="flex">
                <span className="w-9 shrink-0 select-none pr-3 text-right text-[#4b505a]">{i + 1}</span>
                <code>{line}</code>
              </span>
            ))}
          </pre>
          <div className="flex h-8 items-center gap-4 border-b border-line px-3 text-[11.5px]">
            <span className="flex h-full items-center border-b-2 border-highlight font-medium text-text">Results</span>
            <span className="text-faint">Chart</span>
            <span className="text-faint">History</span>
            <span className="ml-auto flex items-center gap-1.5 text-faint">
              <span className="size-1.5 rounded-full bg-[#34b37a]" /> 6 rows · 38 ms
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <table className="w-full font-mono text-[11.5px]">
              <thead className="bg-surface-2 text-[11px] text-faint">
                <tr className="shadow-[inset_0_-1px_0_var(--line)]">
                  <th className="h-7 pl-3 text-left font-medium">region</th>
                  <th className="h-7 px-3 text-right font-medium">orders</th>
                  <th className="h-7 px-3 text-right font-medium">revenue</th>
                  <th className="hidden h-7 px-3 text-right font-medium sm:table-cell">avg_order</th>
                  <th className="hidden h-7 w-[30%] pr-3 text-left font-medium xl:table-cell" aria-hidden />
                </tr>
              </thead>
              <tbody>
                {RESULTS.map((r) => (
                  <tr key={r.region} className="border-b border-line last:border-0">
                    <td className="h-7 pl-3 text-text">{r.region}</td>
                    <td className="px-3 text-right tabular-nums text-muted">{inr.format(r.orders)}</td>
                    <td className="px-3 text-right tabular-nums text-text">{inr.format(r.revenue)}</td>
                    <td className="hidden px-3 text-right tabular-nums text-muted sm:table-cell">{inr.format(Math.round(r.revenue / r.orders))}</td>
                    <td className="hidden pr-3 xl:table-cell" aria-hidden>
                      <span className="block h-2 rounded-[2px] bg-highlight/70" style={{ width: `${(r.revenue / MAX_REVENUE) * 100}%` }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* The pipeline that builds orders_clean, and the table's facts */}
        <aside className="hidden flex-col border-l border-line lg:flex" aria-hidden>
          <div className="border-b border-line p-3">
            <p className="flex items-center justify-between text-[11px] text-faint">
              Dataset
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-[2px] bg-[#9aa3ad]" /> Silver
              </span>
            </p>
            <p className="mt-1 font-mono text-[12.5px] font-medium text-text">orders_clean</p>
            <dl className="mt-2.5 grid grid-cols-2 gap-y-1.5 text-[11px]">
              <dt className="text-faint">Rows</dt>
              <dd className="text-right font-mono tabular-nums text-text">5,380</dd>
              <dt className="text-faint">Columns</dt>
              <dd className="text-right font-mono tabular-nums text-text">9</dd>
              <dt className="text-faint">Refreshed</dt>
              <dd className="text-right text-text">14 min ago</dd>
              <dt className="text-faint">Quality</dt>
              <dd className="flex items-center justify-end gap-1 text-text">
                <span className="size-1.5 rounded-full bg-[#34b37a]" /> 3 of 3 checks pass
              </dd>
            </dl>
          </div>
          <div className="flex flex-1 flex-col p-3">
            <p className="flex items-center justify-between text-[11px] text-faint">
              Pipeline
              <span className="flex items-center gap-1 text-[#5fcb98]">
                <Check className="size-3" strokeWidth={2.5} /> Succeeded · 4.2 s
              </span>
            </p>
            <p className="mt-1 text-[12.5px] font-medium text-text">Daily revenue by region</p>
            <ol className="relative mt-3 flex flex-col gap-2.5">
              <span className="absolute bottom-3 left-[9px] top-3 w-px bg-line-strong" />
              {STEPS.map((s) => (
                <li key={s.name} className="relative flex items-start gap-2.5">
                  <span className="z-10 mt-0.5 flex size-[19px] shrink-0 items-center justify-center rounded-full border border-[#34b37a]/40 bg-surface">
                    <Check className="size-2.5 text-[#34b37a]" strokeWidth={3} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] text-text">{s.name}</span>
                    <span className="block text-[10.5px] text-faint">
                      {s.kind}
                      {s.note && <span className="text-[#e0a43a]"> · {s.note}</span>}
                    </span>
                  </span>
                  <span className="font-mono text-[10.5px] tabular-nums text-faint">{s.rows}</span>
                </li>
              ))}
            </ol>
            <p className="mt-auto border-t border-line pt-2.5 text-[10.5px] text-faint">Runs daily at 06:00 IST · next in 9 h</p>
          </div>
        </aside>
      </div>
    </figure>
  );
}
