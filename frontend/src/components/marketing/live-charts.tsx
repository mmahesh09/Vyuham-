"use client";

import { ArrowDownRight, ArrowUpRight, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from "recharts";

/* Sample data that moves like a live business. All figures are illustrative. */

const C = { line: "#ff9a3d", bar: "#f76b15", hot: "#f0646d", grid: "rgba(255,255,255,0.06)", axis: "#a8978a" };

// Seeded random so server and first client render match.
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** True while the element is on screen, the tab is visible and the viewer allows motion. */
function useLive(ref: RefObject<HTMLElement | null>) {
  const [onScreen, setOnScreen] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !ref.current) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting), { threshold: 0.15 });
    io.observe(ref.current);
    const onVisibility = () => setTabVisible(document.visibilityState === "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ref]);
  return onScreen && tabVisible;
}

function useTick(live: boolean, ms: number, fn: () => void) {
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => fnRef.current(), ms);
    return () => clearInterval(id);
  }, [live, ms]);
}

/** ResponsiveContainer that starts at a positive size, so the first (pre-measure) render does not warn about width/height -1. */
function Fit({ children }: { children: React.ReactElement }) {
  return (
    <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
      {children}
    </ResponsiveContainer>
  );
}

/** Sample amounts in rupees, short form: ₹48.2K, ₹7.8M. */
const money = (v: number) => `₹${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v)}`;

function GlassTooltip({ active, payload, label }: TooltipContentProps<number, string>) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line-strong bg-surface-2/95 px-3 py-2 text-xs shadow-xl backdrop-blur-md">
      {label !== undefined && <p className="text-muted">{label}</p>}
      {payload.map((p) => (
        <p key={String(p.dataKey)} className="font-semibold text-text">
          {typeof p.value === "number" ? money(p.value) : p.value}
        </p>
      ))}
    </div>
  );
}

export function LiveBadge({ label = "Live" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-xs font-medium text-white/80">
      <span className="relative flex size-2">
        <span className="live-ping absolute inline-flex size-full rounded-full bg-accent opacity-75" />
        <span className="relative inline-flex size-2 rounded-full bg-accent" />
      </span>
      {label}
    </span>
  );
}

/* ---------------- Live Sales dashboard (homepage) ---------------- */

/*
 * The Sales dashboard from the app, with sample data that moves: every few seconds a new day of orders
 * arrives, the oldest drops off, and every figure, sentence and chart is recomputed from the same numbers.
 * Each day is generated from its own seed, so the whole state is one number: the first day on screen.
 */

const PRODUCTS = [
  { name: "Brass lamp", base: 82_000, phase: 0 },
  { name: "Teak tray", base: 58_000, phase: 2.1 },
  { name: "Linen throw", base: 46_000, phase: 4.2 },
  { name: "Clay vase", base: 41_000, phase: 1.3 },
  { name: "Copper mug", base: 37_000, phase: 3.4 },
  { name: "Jute rug", base: 22_000, phase: 5.1 },
];
const WINDOW = 28; // days on screen
const FIRST_DAY = Date.UTC(2026, 9, 1); // day 0: 1 Oct 2026

function makeDay(d: number) {
  const r = seeded(d * 31 + 11);
  const weekend = [0, 6].includes(new Date(FIRST_DAY + d * 86_400_000).getUTCDay()) ? 1.18 : 1;
  const products = PRODUCTS.map((p) => Math.round(p.base * (1 + 0.22 * Math.sin(d / 8 + p.phase)) * (0.85 + r() * 0.3) * weekend));
  const total = products.reduce((a, v) => a + v, 0);
  const aov = 1380 + 70 * Math.sin(d / 11) + (r() - 0.5) * 30;
  return { d, products, total, orders: Math.round(total / aov) };
}

const dayLabel = (d: number, withYear = false) =>
  new Date(FIRST_DAY + d * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: withYear ? "numeric" : undefined, timeZone: "UTC" });
const sum = (xs: number[]) => xs.reduce((a, v) => a + v, 0);
/** Last 7 days against the 7 before, as a whole percentage. */
const weekOnWeek = (xs: number[]) => Math.round((sum(xs.slice(-7)) / sum(xs.slice(-14, -7)) - 1) * 100);

/** Eases a shown number to its new value, so figures count rather than jump. */
function useEased(target: number) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const a = from.current;
    if (a === target) return;
    const start = performance.now();
    let id = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 700);
      const v = a + (target - a) * (1 - (1 - k) ** 3);
      from.current = v;
      setShown(v);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [target]);
  return shown;
}

function Spark({ values, className }: { values: number[]; className?: string }) {
  const min = Math.min(...values);
  const span = Math.max(...values) - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / span) * 24}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className} aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function Change({ pct }: { pct: number }) {
  const Icon = pct > 0 ? ArrowUpRight : pct < 0 ? ArrowDownRight : null;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums ${pct > 0 ? "text-highlight" : "text-faint"}`}>
      {Icon && <Icon className="size-3.5" strokeWidth={2.6} aria-hidden />}
      <span className="sr-only">{pct > 0 ? "up" : pct < 0 ? "down" : "no change,"}</span>
      {Math.abs(pct)}%
    </span>
  );
}

function Kpi({ label, value, format, pct, spark }: { label: string; value: number; format: (v: number) => string; pct: number; spark: number[] }) {
  const shown = useEased(value);
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-bg p-4">
      <p className="text-[13px] text-muted">{label}</p>
      <p className="font-display text-[28px] font-medium leading-none tracking-[-0.02em] text-text tabular-nums">{format(shown)}</p>
      <div className="flex items-end justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <Change pct={pct} />
          <span className="hidden text-xs text-faint sm:inline">vs last week</span>
        </span>
        <Spark values={spark} className="h-7 w-16 text-highlight" />
      </div>
    </div>
  );
}

function Panel({ title, headline, up, children, className = "" }: { title: string; headline: string; up?: boolean; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col rounded-xl border border-line bg-bg p-4 ${className}`}>
      <p className="font-outlier text-[11px] uppercase tracking-[0.12em] text-faint">{title}</p>
      <p className="mt-2 flex items-start gap-1.5 text-[15px] font-semibold leading-snug text-text" aria-live="polite">
        {up !== undefined &&
          (up ? <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-highlight" strokeWidth={2.6} aria-hidden /> : <ArrowDownRight className="mt-0.5 size-4 shrink-0 text-faint" strokeWidth={2.6} aria-hidden />)}
        {headline}
      </p>
      {children}
    </div>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="px-1 pb-3 pt-6 text-sm font-semibold text-text first:pt-2">{children}</h3>;
}

export function LiveDashboard() {
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(ref);
  const [first, setFirst] = useState(31); // first day on screen: 1 Nov 2026
  useTick(live, 2600, () => setFirst((f) => f + 1));

  const days = Array.from({ length: WINDOW }, (_, i) => makeDay(first + i));
  const totals = days.map((x) => x.total);
  const orders = days.map((x) => x.orders);
  const aovs = days.map((x) => x.total / x.orders);
  const revenue = sum(totals);
  const orderCount = sum(orders);
  const revPct = weekOnWeek(totals);
  const aovPct = Math.round(((sum(totals.slice(-7)) / sum(orders.slice(-7))) / (sum(totals.slice(-14, -7)) / sum(orders.slice(-14, -7))) - 1) * 100);

  const trend = days.map((x) => ({ t: dayLabel(x.d), v: x.total }));
  const products = PRODUCTS.map((p, i) => {
    const series = days.map((x) => x.products[i]);
    return { name: p.name, v: sum(series), pct: weekOnWeek(series), spark: series.slice(-14) };
  }).sort((a, b) => b.v - a.v);
  const leader = products[0];
  const leaderShare = Math.round((leader.v / revenue) * 100);
  const rising = products.filter((p) => p.pct > 0).length;

  return (
    <div ref={ref} className="overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[0_30px_80px_-40px_rgb(0_0_0/0.6)]">
      {/* App bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
        <p className="text-sm text-muted">
          Dashboards <span className="px-1 text-faint">›</span> <span className="font-medium text-text">Sales</span>
        </p>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-faint sm:inline">
            {dayLabel(first)} – {dayLabel(first + WINDOW - 1, true)} · sample data
          </span>
          <LiveBadge label={live ? "Live" : "Sample"} />
        </div>
      </div>

      <div className="p-3 sm:p-5">
        <GroupLabel>Business performance</GroupLabel>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Revenue" value={revenue} format={money} pct={revPct} spark={totals.slice(-14)} />
          <Kpi label="Orders" value={orderCount} format={(v) => Math.round(v).toLocaleString("en-IN")} pct={weekOnWeek(orders)} spark={orders.slice(-14)} />
          <Kpi label="Average order" value={revenue / orderCount} format={(v) => `₹${Math.round(v).toLocaleString("en-IN")}`} pct={aovPct} spark={aovs.slice(-14)} />
          <Kpi label="Customers" value={Math.round(orderCount / 26)} format={(v) => Math.round(v).toLocaleString("en-IN")} pct={weekOnWeek(orders)} spark={orders.slice(-14)} />
        </div>
        <Panel
          className="mt-3"
          title="Revenue over time"
          up={revPct === 0 ? undefined : revPct > 0}
          headline={revPct === 0 ? "Revenue level with the week before" : `Revenue ${revPct > 0 ? "up" : "down"} ${Math.abs(revPct)}% on the week before`}
        >
          <div className="mt-3 h-[200px] sm:h-[220px]" role="img" aria-label={`Area chart of daily revenue, ${dayLabel(first)} to ${dayLabel(first + WINDOW - 1)}`}>
            <Fit>
              <AreaChart data={trend} margin={{ top: 6, right: 4, left: -8, bottom: 0 }}>
                <defs>
                  <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="t" tick={{ fill: "var(--faint)", fontSize: 11 }} tickLine={false} axisLine={false} interval={6} />
                <YAxis tick={{ fill: "var(--faint)", fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={money} width={56} domain={[0, "auto"]} />
                <Tooltip content={(p) => <GlassTooltip {...(p as TooltipContentProps<number, string>)} />} cursor={{ stroke: "var(--line-strong)" }} />
                <Area type="monotone" dataKey="v" stroke="var(--primary)" strokeWidth={2.2} fill="url(#salesFill)" isAnimationActive animationDuration={700} />
              </AreaChart>
            </Fit>
          </div>
        </Panel>

        <GroupLabel>Product performance</GroupLabel>
        <div className="grid gap-3 lg:grid-cols-[3fr_2fr]">
          <Panel title="Revenue by product" headline={`${leader.name} leads with ${leaderShare}% of revenue`}>
            <div className="mt-3 h-[220px]" role="img" aria-label={`Bar chart of revenue by product. ${products.map((p) => `${p.name} ${money(p.v)}`).join(", ")}`}>
              <Fit>
                <BarChart data={products} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="name" tick={{ fill: "var(--muted)", fontSize: 12 }} tickLine={false} axisLine={false} width={96} />
                  <Tooltip content={(p) => <GlassTooltip {...(p as TooltipContentProps<number, string>)} />} cursor={{ fill: "var(--surface-2)" }} />
                  <Bar dataKey="v" radius={[0, 6, 6, 0]} barSize={18} isAnimationActive animationDuration={600}>
                    {products.map((p, i) => (
                      <Cell key={p.name} fill="var(--primary)" fillOpacity={i === 0 ? 1 : 0.55} />
                    ))}
                  </Bar>
                </BarChart>
              </Fit>
            </div>
          </Panel>
          <Panel title="Week on week" headline={`${rising} of ${products.length} products growing`}>
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">Revenue by product over the last 28 days, with the change from the week before</caption>
              <thead>
                <tr className="text-left text-xs text-faint">
                  <th scope="col" className="pb-2 font-normal">Product</th>
                  <th scope="col" className="pb-2 text-right font-normal">Revenue</th>
                  <th scope="col" className="pb-2 text-right font-normal">Change</th>
                  <th scope="col" className="pb-2 font-normal"><span className="sr-only">Last 14 days</span></th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.name} className="border-t border-line">
                    <th scope="row" className="py-2 text-left font-normal text-text">{p.name}</th>
                    <td className="py-2 text-right tabular-nums text-muted">{money(p.v)}</td>
                    <td className="py-2 text-right"><Change pct={p.pct} /></td>
                    <td className="w-16 py-2 pl-3"><Spark values={p.spark} className={`h-5 w-14 ${p.pct > 0 ? "text-highlight" : "text-faint"}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Story feed cards ---------------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"];
const REVENUE = [24, 25.3, 28.2, 27, 31.2, 32.4, 34.6, 36.8, 37.9, 48.2].map((v, i) => ({ m: MONTHS[i], v: v * 1000 }));
const SPEND = [6.4, 6.1, 6.9, 6.3, 6.7, 9.1].map((v, i) => ({ m: MONTHS[i + 4], v: v * 1000 }));
const CLIENTS = [
  { name: "Halden & Co", v: 22 },
  { name: "Mira Foods", v: 16 },
  { name: "Ostro Labs", v: 12 },
  { name: "Others", v: 50 },
];

function FeedCard({ icon, tone, title, note, children }: { icon: "up" | "down"; tone: string; title: string; note: string; children: React.ReactNode }) {
  const Icon = icon === "up" ? ArrowUpRight : ArrowDownRight;
  return (
    <div className="rounded-xl border border-line bg-surface p-5 sm:p-6">
      <p className="flex items-center gap-2 text-base font-semibold tracking-tight text-white sm:text-lg">
        <Icon className={`size-5 shrink-0 ${tone}`} strokeWidth={2.4} aria-hidden />
        {title}
      </p>
      <p className="mt-1 text-sm text-white/55">{note}</p>
      <div className="mt-4">{children}</div>
    </div>
  );
}

export function StoryFeed() {
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(ref);
  const [rev, setRev] = useState(REVENUE);
  // The current month keeps filling in, like it would mid-month.
  useTick(live, 2200, () =>
    setRev((r) => r.map((p, i) => (i === r.length - 1 ? { ...p, v: Math.min(52000, p.v + Math.random() * 400) } : p))),
  );

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <FeedCard icon="up" tone="text-highlight" title="Total revenue up 27% in October" note="Compared with September">
        <div className="h-[140px]" role="img" aria-label="Line chart of monthly revenue, January to October">
          <Fit>
            <AreaChart data={rev} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="feedFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={C.line} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={C.line} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="m" tick={{ fill: C.axis, fontSize: 11 }} tickLine={false} axisLine={false} />
              <Tooltip content={(p) => <GlassTooltip {...(p as TooltipContentProps<number, string>)} />} cursor={{ stroke: "rgba(255,255,255,0.15)" }} />
              <Area type="monotone" dataKey="v" stroke={C.line} strokeWidth={2.5} fill="url(#feedFill)" animationDuration={500} />
            </AreaChart>
          </Fit>
        </div>
      </FeedCard>

      <div className="grid gap-4 sm:grid-cols-[3fr_2fr]">
        <FeedCard icon="down" tone="text-accent" title="Ad spend up 36% in October" note="Compared with September">
          <div className="h-[120px]" role="img" aria-label="Bar chart of monthly ad spend, October highest">
            <Fit>
              <BarChart data={SPEND} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                <XAxis dataKey="m" tick={{ fill: C.axis, fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip content={(p) => <GlassTooltip {...(p as TooltipContentProps<number, string>)} />} cursor={{ fill: "rgba(255,255,255,0.05)" }} />
                <Bar dataKey="v" radius={[6, 6, 0, 0]}>
                  {SPEND.map((s, i) => (
                    <Cell key={s.m} fill={i === SPEND.length - 1 ? C.hot : C.bar} />
                  ))}
                </Bar>
              </BarChart>
            </Fit>
          </div>
        </FeedCard>
        <FeedCard icon="up" tone="text-highlight" title="Halden & Co leads with 22%" note="Share of revenue this year">
          <div className="relative h-[120px]" role="img" aria-label="Donut chart: Halden & Co 22%, Mira Foods 16%, Ostro Labs 12%, others 50%">
            <Fit>
              <PieChart>
                <Pie data={CLIENTS} dataKey="v" innerRadius="62%" outerRadius="92%" paddingAngle={3} stroke="none" startAngle={90} endAngle={-270}>
                  {CLIENTS.map((c, i) => (
                    <Cell key={c.name} fill={[C.hot, C.line, C.bar, "rgba(255,255,255,0.1)"][i]} />
                  ))}
                </Pie>
              </PieChart>
            </Fit>
            <span className="absolute inset-0 flex items-center justify-center text-lg font-semibold text-white">22%</span>
          </div>
        </FeedCard>
      </div>
    </div>
  );
}

/* ---------------- Bento pieces ---------------- */

export function SyncCard() {
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive(ref);
  const [secs, setSecs] = useState(4);
  const [rows, setRows] = useState(() => {
    const r = seeded(3);
    return Array.from({ length: 24 }, (_, i) => ({ i, v: 40 + Math.round(r() * 30 + i * 1.5) }));
  });
  useTick(live, 1000, () => {
    if (secs >= 6) {
      setSecs(0);
      setRows((rs) => {
        const last = rs[rs.length - 1];
        return [...rs.slice(1), { i: last.i + 1, v: Math.max(30, last.v + Math.round((Math.random() - 0.4) * 10)) }];
      });
    } else setSecs(secs + 1);
  });
  return (
    <div ref={ref} className="flex flex-1 flex-col justify-end gap-3">
      <div className="h-[110px]" aria-hidden>
        <Fit>
          <AreaChart data={rows} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="syncFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={C.hot} stopOpacity={0.35} />
                <stop offset="100%" stopColor={C.hot} stopOpacity={0} />
              </linearGradient>
            </defs>
            <Area type="monotone" dataKey="v" stroke={C.hot} strokeWidth={2} fill="url(#syncFill)" animationDuration={500} />
          </AreaChart>
        </Fit>
      </div>
      <p className="flex items-center gap-2 text-sm text-white/60">
        <RefreshCw className={`size-3.5 text-highlight ${secs === 0 ? "animate-spin" : ""}`} strokeWidth={2.2} aria-hidden />
        orders table · synced {secs === 0 ? "just now" : `${secs} min ago`}
      </p>
    </div>
  );
}

const RANGES = { "7D": 7, "30D": 30, "90D": 90 } as const;
type Range = keyof typeof RANGES;

function rangeData(days: number) {
  const r = seeded(days);
  let v = 1200;
  return Array.from({ length: days }, (_, i) => {
    v = Math.max(600, v + (r() - 0.45) * 180);
    return { d: `Day ${i + 1}`, v: Math.round(v) };
  });
}

export function FilterDemo() {
  const [range, setRange] = useState<Range>("30D");
  const data = rangeData(RANGES[range]);
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex w-fit gap-1 rounded-full border border-white/10 bg-white/[0.05] p-1" role="group" aria-label="Date range">
        {(Object.keys(RANGES) as Range[]).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={range === r}
            onClick={() => setRange(r)}
            className={`min-h-9 rounded-full px-4 text-[13px] font-medium transition-colors ${
              range === r ? "bg-white/15 text-white" : "text-white/60 hover:text-white"
            }`}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="h-[110px]" role="img" aria-label={`Daily revenue for the last ${RANGES[range]} days`}>
        <Fit>
          <BarChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
            <Tooltip content={(p) => <GlassTooltip {...(p as TooltipContentProps<number, string>)} />} cursor={{ fill: "rgba(255,255,255,0.05)" }} />
            <Bar dataKey="v" fill={C.bar} radius={[3, 3, 0, 0]} animationDuration={500} />
          </BarChart>
        </Fit>
      </div>
    </div>
  );
}
