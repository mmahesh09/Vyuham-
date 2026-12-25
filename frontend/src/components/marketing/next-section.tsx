"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { SNAPSHOTS } from "@/components/marketing/lake-canvas";
import { CUTOFFS, LEFT, TEST } from "@/components/marketing/ml-preview";
import { Seen } from "@/components/marketing/seen";

/*
 * The newest feature and the next one, near the end of the homepage: two small previews on the sample data of
 * ml-preview.tsx and lake-canvas.tsx. Nothing here links to a working page.
 */
const n = (v: number) => v.toLocaleString("en-US");

/** Steps through `frames` once when the card scrolls into view. It rests on the last one: also without JavaScript or motion. */
function usePlay(frames: number[], ms: number) {
  const [at, setAt] = useState(frames[frames.length - 1]);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval>>(undefined);
  useEffect(() => () => clearInterval(timer.current), []);
  const play = () => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let i = 0;
    setPlaying(true);
    setAt(frames[0]);
    timer.current = setInterval(() => {
      i += 1;
      setAt(frames[i]);
      if (i < frames.length - 1) return;
      clearInterval(timer.current);
      setPlaying(false);
    }, ms);
  };
  /** Someone took over: stop playing and show their choice. */
  const pick = useCallback((i: number) => {
    clearInterval(timer.current);
    setPlaying(false);
    setAt(i);
  }, []);
  return { at, playing, play, pick };
}

const SWEEP = [0, 1, 2, 3, 4, 3, 2];
const MONTHS = [-1, 0, 1, 2];

function ChurnCard() {
  const { at, playing, play, pick } = usePlay(SWEEP, 480);
  const cut = CUTOFFS[at];
  const cells = [
    { n: cut.hit, label: "flagged, and left", good: true },
    { n: cut.miss, label: "flagged, but stayed" },
    { n: LEFT - cut.hit, label: "missed, and left" },
    { n: TEST - LEFT - cut.miss, label: "left alone, and stayed", good: true },
  ];
  return (
    <Seen onSeen={play}>
      <label className="m-cut">
        <span>
          Flag a customer when the risk is above <b>{cut.risk}%</b>
        </span>
        <input type="range" min={0} max={CUTOFFS.length - 1} step={1} value={at} onChange={(e) => pick(+e.target.value)} aria-valuetext={`${cut.risk}%`} />
      </label>
      <dl className="m-cells" aria-live={playing ? "off" : "polite"}>
        {cells.map(({ n: count, label, good }) => (
          <div key={label} data-good={good || undefined}>
            <dt>{label}</dt>
            <dd>{count}</dd>
          </div>
        ))}
      </dl>
    </Seen>
  );
}

function SnapshotCard() {
  const { at, playing, play, pick } = usePlay(MONTHS, 800);
  const shown = SNAPSHOTS[at];
  return (
    <Seen onSeen={play}>
      <p className="d-next__say" aria-live={playing ? "off" : "polite"}>
        {shown ? (
          <>
            After {shown.month}, bronze.trips held <b>{n(shown.rows)}</b> rows.
          </>
        ) : (
          "No snapshots yet."
        )}
      </p>
      <div className="l-snaps" role="group" aria-label="Snapshot">
        {SNAPSHOTS.map((s, i) => (
          <button key={s.month} type="button" disabled={playing && i > at} aria-pressed={i === at} onClick={() => pick(i)}>
            <i style={{ "--h": s.rows / SNAPSHOTS[SNAPSHOTS.length - 1].rows } as React.CSSProperties} />
            <b>{s.month}</b>
            <small>{playing && i > at ? "Not written" : `${n(s.rows)} rows`}</small>
          </button>
        ))}
      </div>
    </Seen>
  );
}

const NEXT = [
  { status: "Available now, free in beta", piece: <ChurnCard />, title: "Predict a column", text: "Vyuham trains a few models, tests them on rows they never saw, and tells you if they beat a guess." },
  { status: "In development", piece: <SnapshotCard />, title: "Iceberg tables", text: "Monthly folders of Parquet become one table you can read as it was." },
];

export function NextSection() {
  return (
    <section aria-labelledby="next-title" className="d-sec">
      <div className="d-head">
        <h2 id="next-title" className="d-h2">
          New, and next
        </h2>
        <p className="d-lead">Predict a column is on every dataset today. Iceberg tables are still being built. Try both here, on sample data.</p>
      </div>
      <div className="d-work d-next">
        {NEXT.map(({ status, piece, title, text }) => (
          <div key={title}>
            <p className="d-next__status">{status}</p>
            <div className="d-piece">{piece}</div>
            <h3 className="d-h4">{title}</h3>
            <p>{text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
