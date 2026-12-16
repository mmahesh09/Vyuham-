"use client";

import { scalePoint } from "d3-scale";
import { linkHorizontal, linkVertical } from "d3-shape";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";

import { LazyMount } from "@/components/marketing/lazy-mount";
import { Key, SectionHead } from "@/components/marketing/section-head";

/** Sources named on the homepage; examples of what Vyuham reads, not a full list. */
const SOURCES = ["PostgreSQL", "MySQL", "SQL Server", "Redshift"];
const LAYERS = [
  { id: "bronze", label: "Bronze", caption: "Raw copy" },
  { id: "silver", label: "Silver", caption: "Cleaned and deduplicated" },
  { id: "gold", label: "Gold", caption: "Business-ready tables" },
] as const;
const TEAMS = ["Analysts", "Data engineers"];
const COLUMNS = ["sources", "bronze", "silver", "gold", "teams"];

type Box = { id: string; label: string; x: number; y: number; w: number; h: number; layer?: boolean; gold?: boolean };
type Link = { id: string; d: string; gold: boolean };

/** d3 computes positions and paths; React renders them. `vertical` stacks the columns as rows for phones. */
function layout(vertical: boolean) {
  const W = vertical ? 360 : 960;
  const H = vertical ? 600 : 400;
  const main = scalePoint<string>().domain(COLUMNS).range(vertical ? [48, H - 48] : [86, W - 86]);
  const cross = (n: number) =>
    scalePoint<number>()
      .domain(Array.from({ length: n }, (_, i) => i))
      .range(vertical ? [62, W - 62] : [70, H - 90])
      .padding(n === 1 ? 0.5 : 0);
  const at = (col: string, i: number, n: number) => {
    const m = main(col)!;
    const c = n === 1 ? (vertical ? W / 2 : (H - 20) / 2) : cross(n)(i)!;
    return vertical ? { x: c, y: m } : { x: m, y: c };
  };
  const size = vertical ? { src: [72, 30], layer: [104, 40], team: [110, 34] } : { src: [124, 34], layer: [128, 46], team: [136, 38] };

  const sources: Box[] = SOURCES.map((s, i) => ({ id: `s${i}`, label: s, ...at("sources", i, SOURCES.length), w: size.src[0], h: size.src[1] }));
  const layers: Box[] = LAYERS.map((l) => ({ id: l.id, label: l.label, ...at(l.id, 0, 1), w: size.layer[0], h: size.layer[1], layer: true, gold: l.id === "gold" }));
  const teams: Box[] = TEAMS.map((t, i) => ({ id: `t${i}`, label: t, ...at("teams", i, TEAMS.length), w: size.team[0], h: size.team[1] }));

  const make = vertical ? linkVertical() : linkHorizontal();
  const out = (b: Box): [number, number] => (vertical ? [b.x, b.y + b.h / 2] : [b.x + b.w / 2, b.y]);
  const into = (b: Box): [number, number] => (vertical ? [b.x, b.y - b.h / 2] : [b.x - b.w / 2, b.y]);
  const link = (a: Box, b: Box, gold = false): Link => ({ id: `${a.id}-${b.id}`, d: make({ source: out(a), target: into(b) })!, gold });

  const [bronze, silver, gold] = layers;
  const links = [
    ...sources.map((s) => link(s, bronze)),
    link(bronze, silver),
    link(silver, gold),
    ...teams.map((t) => link(gold, t, true)),
  ];
  const captions = layers.map((l, i) => ({ text: LAYERS[i].caption, x: vertical ? l.x + l.w / 2 + 10 : l.x, y: vertical ? l.y : l.y + l.h / 2 + 22 }));
  return { W, H, boxes: [...sources, ...layers, ...teams], links, captions, vertical };
}

const LAYOUTS = { wide: layout(false), narrow: layout(true) };

function useMedia(query: string, server: boolean) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => server,
  );
}

function DataFlowDiagram() {
  const narrow = useMedia("(max-width: 40rem)", false);
  const reduced = useMedia("(prefers-reduced-motion: reduce)", true);
  const { W, H, boxes, links, captions, vertical } = narrow ? LAYOUTS.narrow : LAYOUTS.wide;
  const ref = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, "");

  // The dots are SMIL animations: pause them while the scene is off-screen.
  useEffect(() => {
    const svg = ref.current;
    if (!svg || reduced) return;
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? svg.unpauseAnimations() : svg.pauseAnimations()));
    io.observe(svg);
    return () => io.disconnect();
  }, [reduced, narrow]);

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label="Data flows from your databases into Bronze, a raw copy; then Silver, cleaned and deduplicated; then Gold, business-ready tables used by analysts and data engineers."
    >
      <g fill="none" strokeWidth={1}>
        {links.map((l) => (
          <path key={l.id} id={`${uid}-${l.id}`} d={l.d} stroke={l.gold ? "var(--primary)" : "var(--line-strong)"} strokeOpacity={l.gold ? 0.6 : 1} />
        ))}
      </g>

      {!reduced &&
        links.map((l, i) => (
          <circle key={l.id} r={2.5} fill={l.gold ? "var(--primary)" : "var(--muted)"}>
            <animateMotion dur="2.4s" begin={`${(i % 4) * 0.6}s`} repeatCount="indefinite">
              <mpath href={`#${uid}-${l.id}`} />
            </animateMotion>
          </circle>
        ))}

      {boxes.map((b) => (
        <g key={b.id} transform={`translate(${b.x - b.w / 2},${b.y - b.h / 2})`}>
          <rect
            width={b.w}
            height={b.h}
            rx={8}
            fill={b.gold ? "var(--primary)" : "var(--surface)"}
            stroke={b.gold ? "var(--primary)" : "var(--line-strong)"}
          />
          <text
            x={b.w / 2}
            y={b.h / 2}
            dy="0.35em"
            textAnchor="middle"
            fontSize={vertical ? 11 : 13}
            fontWeight={b.layer ? 600 : 500}
            fill={b.gold ? "var(--primary-foreground)" : "var(--text)"}
          >
            {b.label}
          </text>
        </g>
      ))}

      {captions.map((c) => (
        <text key={c.text} x={c.x} y={c.y} dy="0.35em" textAnchor={vertical ? "start" : "middle"} fontSize={vertical ? 10.5 : 12} fill="var(--muted)">
          {c.text}
        </text>
      ))}
    </svg>
  );
}

/** Homepage: how data moves through Vyuham, from source databases through Bronze, Silver and Gold to the teams. */
export function DataFlowSection() {
  return (
    <section id="flow" aria-labelledby="flow-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <SectionHead
          id="flow-title"
          label="Data Engineering"
          body="Vyuham copies each source as it is, cleans it in Silver and publishes Gold tables your teams can rely on. Each sync saves a version of the dataset, and the lineage graph shows which dashboards read it."
        >
          From raw tables to <Key>trusted ones</Key>
        </SectionHead>
        <ol className="sr-only">
          <li>Sources: PostgreSQL, MySQL, MariaDB, SQL Server, Redshift, files and Google Sheets.</li>
          {LAYERS.map((l) => (
            <li key={l.id}>
              {l.label}: {l.caption}.
            </li>
          ))}
          <li>Used by analysts and data engineers.</li>
        </ol>
        <LazyMount minHeight="clamp(320px, 42vw, 420px)">
          <DataFlowDiagram />
        </LazyMount>
      </div>
    </section>
  );
}
