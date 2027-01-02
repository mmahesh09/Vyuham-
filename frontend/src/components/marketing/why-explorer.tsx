"use client";

import { useState } from "react";

import { Seen } from "@/components/marketing/seen";

import "./why-explorer.css";

const MONTHS = ["December", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November"];

/** The sample workspace's revenue by month, December 2025 to November 2026: public/product/ai-why.webp shows the same figures. */
const REVENUE = {
  channel: {
    Direct: [151109, 173030, 182076, 228592, 231270, 269891, 272724, 336645, 305105, 312625, 328171, 458300],
    Email: [57989, 92609, 86358, 169355, 123727, 133060, 176744, 159593, 182137, 174024, 195505, 293663],
    Ads: [79081, 82374, 82511, 94455, 111096, 140071, 126630, 144776, 198110, 165848, 220600, 218533],
    Referral: [84223, 49603, 50654, 66736, 69237, 77830, 94815, 76615, 122227, 139024, 128271, 122519],
  },
  region: {
    East: [88609, 104400, 88854, 148258, 146711, 140562, 146057, 168746, 219843, 211749, 244775, 273533],
    North: [98064, 84869, 111388, 121941, 105042, 156399, 179586, 165235, 182907, 168678, 221126, 294857],
    South: [80218, 100201, 105257, 143975, 135620, 166895, 185523, 179536, 212498, 184215, 211795, 285623],
    West: [105511, 108146, 96100, 144964, 147957, 156996, 159747, 204112, 192331, 226879, 194851, 239002],
  },
  product: {
    "Block-print cushion": [55426, 47936, 41944, 63665, 74900, 71155, 80143, 89880, 95123, 119091, 122836, 148302],
    "Brass lamp": [132930, 115839, 110142, 201294, 180405, 163314, 218385, 254466, 277254, 239274, 252567, 315234],
    "Ceramic mug": [17101, 20242, 25826, 26524, 33853, 29316, 34900, 34900, 44672, 42927, 45370, 64914],
    "Copper bottle": [43956, 72927, 89910, 89910, 55944, 104895, 122877, 105894, 118881, 142857, 171828, 195804],
    "Cotton throw": [75342, 83136, 75342, 124704, 115611, 153282, 136395, 138993, 149385, 137694, 167571, 207840],
    "Teak tray": [47647, 57536, 58435, 53041, 74617, 98890, 78213, 93496, 122264, 109678, 112375, 160921],
  },
};
type Split = keyof typeof REVENUE;
const SPLITS = Object.keys(REVENUE) as Split[];

const TOTALS = MONTHS.map((_, m) => Object.values(REVENUE.channel).reduce((sum, values) => sum + values[m], 0));
const PEAK = Math.max(...TOTALS);

/** 807579 → "807.6k", as the app writes it (backend/app/insights.py). */
function compact(value: number) {
  const [size, suffix] = value >= 1e6 ? [1e6, "M"] : value >= 1e3 ? [1e3, "k"] : [1, ""];
  return `${+(value / size).toFixed(1)}${suffix}`;
}

/** The app's own sums (backend/app/drivers.py): a part's change, and its share of the total change. Biggest movers first. */
function explain(month: number, split: Split) {
  const from = TOTALS[month - 1];
  const to = TOTALS[month];
  const change = to - from;
  const parts = Object.entries(REVENUE[split])
    .map(([name, values]) => ({ name, change: values[month] - values[month - 1], share: (values[month] - values[month - 1]) / change }))
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return { from, to, change, parts };
}

function reason({ change, parts: [top] }: ReturnType<typeof explain>) {
  const by = compact(Math.abs(top.change));
  if (top.share > 1) return `${top.name} ${top.change > 0 ? "rose" : "fell"} by ${by}, more than the whole ${change > 0 ? "rise" : "fall"}.`;
  if (top.share > 0) return `${top.name} accounts for ${Math.round(top.share * 100)}% of the ${change > 0 ? "rise" : "fall"}.`;
  return `${top.name} moved against the total, by ${by}.`;
}

/** Pick a month and see which part of the business moved it: the app's Why panel, on the sample's twelve months. */
/** `foot` closes the section: under the verdict on a wide screen, after the parts on a narrow one. */
export function WhyExplorer({ foot }: { foot?: React.ReactNode } = {}) {
  const [month, setMonth] = useState(9);
  const [split, setSplit] = useState<Split>("channel");
  const why = explain(month, split);
  const { from, to, change, parts } = why;
  const widest = Math.abs(parts[0].change);

  return (
    <Seen className="v-seen w-why">
      <fieldset className="w-months">
        <legend className="sr-only">Month to explain</legend>
        {MONTHS.map((name, m) => {
          const column = (
            <span className="w-col" style={{ "--h": TOTALS[m] / PEAK, "--i": m } as React.CSSProperties}>
              <span className="w-value">{compact(TOTALS[m])}</span>
              <i aria-hidden />
            </span>
          );
          const label = (
            <span className="w-name">
              {name.slice(0, 3)}
              <span className="sr-only">{name.slice(3)}</span>
            </span>
          );
          // The first month has nothing before it to be compared with
          if (m === 0)
            return (
              <div key={name} data-from={month === 1 || undefined}>
                {column}
                {label}
              </div>
            );
          return (
            <label key={name} data-from={m === month - 1 || undefined}>
              <input type="radio" name="why-month" className="sr-only" checked={m === month} onChange={() => setMonth(m)} />
              {column}
              {label}
            </label>
          );
        })}
      </fieldset>

      <div className="w-answer">
        <div className="w-say" aria-live="polite">
          <p className="w-from">
            {MONTHS[month - 1]} {compact(from)}, {MONTHS[month]} {compact(to)}
          </p>
          <p className="w-verdict">
            Revenue {change > 0 ? "rose" : "fell"} {Math.abs((change / from) * 100).toFixed(0)}% in {MONTHS[month]}. <span>{reason(why)}</span>
          </p>
        </div>
        <div className="w-breakdown">
          <fieldset className="w-split">
            <legend>Split by</legend>
            {SPLITS.map((s) => (
              <label key={s}>
                <input type="radio" name="why-split" className="sr-only" checked={s === split} onChange={() => setSplit(s)} />
                {s}
              </label>
            ))}
          </fieldset>
          <ol className="w-parts">
            {parts.map(({ name, change: moved }, i) => (
              <li key={i} data-top={i === 0 || undefined}>
                <span>{name}</span>
                <span className="w-track" aria-hidden>
                  <i style={{ transform: `scaleX(${moved / widest})` }} />
                </span>
                <b>
                  {moved < 0 ? "−" : moved > 0 ? "+" : ""}
                  {compact(Math.abs(moved))}
                </b>
              </li>
            ))}
          </ol>
          <p className="w-note">Each bar is one part&apos;s change from the month before.</p>
        </div>
        {foot && <div className="w-foot">{foot}</div>}
      </div>
    </Seen>
  );
}
