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
