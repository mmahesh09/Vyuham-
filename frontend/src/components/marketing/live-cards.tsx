"use client";

import { Braces, Check, CloudCog, Database, FileSpreadsheet, FileText, FolderArchive, Layers, RotateCcw } from "lucide-react";
import { useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import AIPlan, { type PlanStep } from "@/components/kokonutui/ai-plan";
import MetricCard, { type MetricPoint } from "@/components/kokonutui/metric-card";
import { Marquee } from "@/components/ui/marquee";
import { NumberTicker } from "@/components/ui/number-ticker";

import "./live-cards.css";

/* ---------- Revenue you can drag ---------- */

const CHANNELS = ["Direct", "Email", "Ads", "Referral"];
/** Each channel's share of revenue: the bars of "Revenue by channel" in apple-ask.tsx. */
const SHARES = [0.41, 0.24, 0.21, 0.14];
/** The last 30 days and the 30 before, matching dashboard.webp and WhyVisual: 872.5K to 1.1M, up 25%. */
const TOTALS = [872_500, 1_092_900];

/** Sixty sample days ending 30 Nov 2026, scaled so each half adds up to its total. Seeded: server and browser agree. */
const DAYS: MetricPoint[] = (() => {
  let seed = 19;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const end = Date.UTC(2026, 10, 30);
  return TOTALS.flatMap((total, half) => {
    const days = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(end - (59 - half * 30 - i) * 86_400_000);
      const weekend = date.getUTCDay() % 6 === 0;
      return {
        date: date.toISOString().slice(0, 10),
        parts: SHARES.map((share) => share * (1 + i * 0.009) * (weekend ? 1.22 : 1) * (0.86 + random() * 0.28)),
      };
    });
    const sums = CHANNELS.map((_, c) => days.reduce((s, d) => s + d.parts[c], 0));
    return days.map((d) => ({ ...d, parts: d.parts.map((v, c) => Math.round((v / sums[c]) * SHARES[c] * total)) }));
  });
})();

/** The dashboard's own KPI row. */
const KPIS = [
  { name: "Orders", value: 5.5, unit: "K", places: 1 },
  { name: "Average order", value: 1.4, unit: "K", places: 1 },
  { name: "Customers", value: 216, unit: "", places: 0 },
];

export function RevenueCard({ className }: { className?: string }) {
  return (
    <MetricCard className={className} label="Revenue" segments={CHANNELS} data={DAYS} events={[]} periods={[7, 14, 30]} format="number" />
  );
}

export function LiveRevenue() {
  return (
    <div className="a-live">
      <div className="a-live__copy">
        <h3 className="a-h3">Go on, drag across it.</h3>
        <p>Pick a day, a stretch of days or one channel. The total, the change and the split follow.</p>
        <dl>
          {KPIS.map((k) => (
            <div key={k.name}>
              <dt>{k.name}</dt>
              <dd>
                <NumberTicker value={k.value} decimalPlaces={k.places} />
                {k.unit}
              </dd>
            </div>
          ))}
        </dl>
        <p className="a-live__note">Sample workspace</p>
      </div>
      <RevenueCard className="a-live__card" />
    </div>
  );
}

/* ---------- The AI Data Engineer's draft ---------- */

/** The orders of the scroll story (apple-story.tsx), so the row counts are the ones the page has already shown. */
const DRAFT = [
  { title: "Read orders", detail: "8 rows read" },
  { title: "Remove duplicates", detail: "1 duplicate dropped, 7 rows left" },
  { title: "Keep paid orders", detail: "1 refund dropped, 6 rows left" },
  { title: "Stop blanks at a quality gate", detail: "1 blank amount held back, 5 rows left" },
  { title: "Total revenue by day", detail: "3 daily totals" },
];
const N = DRAFT.length;
/** Ticks: 1 to N write the steps, the next N test-run them, and READY waits for a person. */
const READY = N * 2 + 1;

export function AiDraft() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: true, amount: 0.5 });
  const still = useReducedMotion();
  const [tick, setTick] = useState(1);
  const [approved, setApproved] = useState(false);

  useEffect(() => {
    if (!seen || tick >= READY) return;
    const t = setTimeout(() => setTick(still ? READY : tick + 1), still ? 0 : tick <= N ? 520 : 1300);
    return () => clearTimeout(t);
  }, [seen, still, tick]);

  const drafting = tick <= N;
  const at = tick - N - 1;
  const steps: PlanStep[] = DRAFT.slice(0, drafting ? tick : N).map((s, i) => ({
    id: s.title,
    ...s,
    status: drafting || i > at ? "pending" : i === at ? "running" : "done",
  }));
  const ready = tick >= READY;

  return (
    <div ref={ref} className="a-draft">
      <p className="a-draft__ask">Daily revenue from paid orders, no duplicates</p>
      <AIPlan className="a-draft__plan" title="Daily revenue" steps={steps} drafting={drafting} doneLabel="Test run passed" />
      <div className="a-draft__foot">
        <p role="status">{approved ? "Saved to your pipelines." : ready ? "Nothing is saved until you approve it." : "Checking against your tables."}</p>
        {approved ? (
          <button
            type="button"
            className="a-draft__again"
            onClick={() => {
              setApproved(false);
              setTick(1);
            }}
          >
            <RotateCcw aria-hidden /> Draft again
          </button>
        ) : (
          <button type="button" className="a-draft__ok" disabled={!ready} onClick={() => setApproved(true)}>
            <Check aria-hidden /> Approve
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- What else it reads ---------- */

/** Hosted versions reached through the connectors in integrations.ts, and the upload formats. */
const ALSO = [
  { icon: Database, name: "Supabase" },
  { icon: FileSpreadsheet, name: "Excel" },
  { icon: Database, name: "Neon" },
  { icon: FileText, name: "CSV" },
  { icon: CloudCog, name: "Azure SQL Database" },
  { icon: Layers, name: "Parquet" },
  { icon: Braces, name: "JSON" },
  { icon: FolderArchive, name: "Zipped Parquet folders" },
];

export function AlsoReads() {
  return (
    <div className="a-also">
      <p>And hosted databases and files, too.</p>
      <Marquee pauseOnHover repeat={3} className="a-also__row">
        {ALSO.map(({ icon: Icon, name }) => (
          <span key={name}>
            <Icon strokeWidth={1.6} aria-hidden /> {name}
          </span>
        ))}
      </Marquee>
    </div>
  );
}
