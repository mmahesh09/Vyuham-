"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The hero's isometric illustration: Bronze, Silver and Gold as three stacked glass slabs, the Ask plane
 * floating over Gold with a chart that draws itself, and the databases Vyuham reads on tags around the base.
 * Points of light carry rows up from the sources through each layer into Ask. With a fine pointer the
 * layers drift apart by depth as the mouse moves.
 * Geometry: 30° isometric; a slab's top face is a diamond of half-width 210 and half-height 121.
 * Entrance motion lives in site.css (.s-layers); under prefers-reduced-motion nothing moves.
 */

const ACCENT = "#F76B15";
const LIGHT = "#FFB27A";
const DEEP = "#7A2E05";
const DEEPEST = "#2A1003";

/** A tag lying flat on the ground plane; `m` is the plane's matrix for that edge. */
function Tag({ m, width, label }: { m: string; width: number; label: string }) {
  return (
    <g transform={`matrix(${m})`}>
      <rect x={-4} y={-13} width={width} height={19} fill="rgba(10,10,12,0.7)" stroke="rgba(255,255,255,0.28)" />
      <text x={6} y={1}>
        {label}
      </text>
    </g>
  );
}

/** One glass slab: two side faces, the top face, a lit back edge, and its name along the front-left side. */
function Slab({ cy, alpha, label, className }: { cy: number; alpha: number; label: string; className: string }) {
  const t = 16;
  return (
    <g className={className}>
      <polygon points={`130,${cy} 340,${cy + 121} 340,${cy + 121 + t} 130,${cy + t}`} fill={DEEP} fillOpacity={0.85} />
      <polygon points={`340,${cy + 121} 550,${cy} 550,${cy + t} 340,${cy + 121 + t}`} fill={DEEPEST} />
      <polygon points={`340,${cy - 121} 550,${cy} 340,${cy + 121} 130,${cy}`} fill="url(#hl-glass)" fillOpacity={alpha} />
      <polygon points={`340,${cy - 121} 550,${cy} 340,${cy + 121} 130,${cy}`} fill="none" stroke="rgba(255,255,255,0.22)" />
      <polyline points={`130,${cy} 340,${cy - 121} 550,${cy}`} fill="none" stroke="url(#hl-edge)" strokeWidth={1.2} />
      <text transform={`matrix(0.866,0.5,0,1,158,${cy + 28})`} fontSize={9.5} fill="rgba(255,255,255,0.88)">
        {label}
      </text>
    </g>
  );
}

/** Rows and columns on Gold's top face: Gold is a table. */
const GOLD_ROWS = [1, 2, 3, 4, 5].map((k) => `M${130 + 35 * k},${320 - 20.17 * k} L${340 + 35 * k},${441 - 20.17 * k}`);
const GOLD_COLS = [1, 2, 3].map((j) => `M${130 + 52.5 * j},${320 + 30.25 * j} L${340 + 52.5 * j},${199 + 30.25 * j}`);

/** Paths the points of light travel: from a source tag, up through the layers, into Ask. */
const FLOWS = [
  { d: "M190,500 L235,470 L235,300 L235,150", dur: "4.2s", begin: "2.6s" },
  { d: "M490,500 L445,470 L445,300 L445,150", dur: "4.8s", begin: "3.4s" },
  { d: "M120,420 L200,420 L200,320 L200,140", dur: "5.4s", begin: "4.1s" },
  { d: "M560,420 L480,420 L480,320 L480,140", dur: "5s", begin: "4.8s" },
];

export function HeroLayers() {
  const ref = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    setMoving(!still.matches);
    const el = ref.current;
    if (!el || still.matches || !window.matchMedia("(pointer: fine)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width / 2)));
        const y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height / 2)));
        el.style.setProperty("--px", x.toFixed(3));
        el.style.setProperty("--py", y.toFixed(3));
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="s-layers-wrap">
      <svg
        viewBox="0 0 680 640"
        role="img"
        aria-label="Bronze, Silver and Gold layers stacked, with an Ask plane above Gold, fed by PostgreSQL, MySQL, SQL Server and Redshift"
        className="s-layers"
      >
        <defs>
          <linearGradient id="hl-top" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={LIGHT} />
            <stop offset="0.55" stopColor={ACCENT} />
            <stop offset="1" stopColor="#E0580A" />
          </linearGradient>
          <linearGradient id="hl-side" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={ACCENT} />
            <stop offset="1" stopColor={DEEP} />
          </linearGradient>
          <linearGradient id="hl-glass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={LIGHT} />
            <stop offset="1" stopColor={ACCENT} stopOpacity={0.4} />
          </linearGradient>
          <linearGradient id="hl-edge" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity={0.1} />
            <stop offset="0.5" stopColor="#fff" stopOpacity={0.9} />
            <stop offset="1" stopColor="#fff" stopOpacity={0.1} />
          </linearGradient>
          <linearGradient id="hl-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity={0.28} />
            <stop offset="1" stopColor="#fff" stopOpacity={0} />
          </linearGradient>
          <radialGradient id="hl-spark">
            <stop offset="0" stopColor="#fff" />
            <stop offset="0.4" stopColor={LIGHT} />
            <stop offset="1" stopColor={ACCENT} stopOpacity={0} />
          </radialGradient>
        </defs>

        {/* Depth 0: the ground, its long construction lines, and the sources */}
        <g className="s-depth s-depth--0">
          <g stroke="rgba(255,255,255,0.07)">
            <line x1={-300} y1={255} x2={340} y2={625} />
            <line x1={980} y1={255} x2={340} y2={625} />
            <line x1={-120} y1={186} x2={660} y2={636} />
            <line x1={800} y1={186} x2={20} y2={636} />
          </g>
          <g fill="none" stroke="rgba(255,255,255,0.18)">
            <polygon points="340,255 660,440 340,625 20,440" />
            <polygon points="340,300 582,440 340,580 98,440" strokeDasharray="3 5" />
          </g>
          <g fontSize={11} fill="rgba(255,255,255,0.8)">
            <Tag m="0.866,0.5,-0.866,0.5,150,520" width={86} label="PostgreSQL" />
            <Tag m="0.866,-0.5,0.866,0.5,470,560" width={62} label="MySQL" />
            <Tag m="0.866,-0.5,0.866,0.5,34,420" width={80} label="SQL Server" />
            <Tag m="0.866,0.5,-0.866,0.5,575,385" width={74} label="Redshift" />
          </g>
        </g>

        <g className="s-depth s-depth--1">
          <Slab className="s-slab s-slab--1" cy={420} alpha={0.2} label="Bronze · raw rows" />
        </g>
        <g className="s-depth s-depth--2">
          <Slab className="s-slab s-slab--2" cy={370} alpha={0.36} label="Silver · cleaned" />
        </g>

        {/* Points of light: rows moving up from the sources, through the layers, into Ask */}
        {moving && (
          <g className="s-flows">
            {FLOWS.map((f) => (
              <circle key={f.d} r={3.2} fill="url(#hl-spark)" opacity={0}>
                <animateMotion dur={f.dur} begin={f.begin} repeatCount="indefinite" path={f.d} keyPoints="0;1" keyTimes="0;1" calcMode="linear" />
                <animate attributeName="opacity" dur={f.dur} begin={f.begin} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;0.1;0.85;1" />
              </circle>
            ))}
          </g>
        )}

        <g className="s-depth s-depth--3">
          <g fill="none" stroke="rgba(255,255,255,0.32)" strokeDasharray="2 4">
            <line x1={130} y1={140} x2={130} y2={320} />
            <line x1={550} y1={140} x2={550} y2={320} />
            <line x1={340} y1={261} x2={340} y2={441} />
          </g>
          <g className="s-slab s-slab--3 s-slab--gold">
            <polygon points="130,320 340,441 340,457 130,336" fill="url(#hl-side)" />
            <polygon points="340,441 550,320 550,336 340,457" fill={DEEP} />
            <polygon points="340,199 550,320 340,441 130,320" fill="url(#hl-top)" />
            <path d={[...GOLD_ROWS, ...GOLD_COLS].join(" ")} stroke="rgba(255,255,255,0.22)" fill="none" />
            <polygon points="340,199 550,320 340,441 130,320" fill="none" stroke="rgba(255,255,255,0.55)" />
            <polyline points="130,320 340,199 550,320" fill="none" stroke="url(#hl-edge)" strokeWidth={1.6} />
            <text transform="matrix(0.866,0.5,0,1,158,348)" fontSize={9.5} fill="#FFFFFF">
              Gold · trusted
            </text>
          </g>
        </g>

        <g className="s-depth s-depth--4">
          <g className="s-askp">
            <polygon points="340,19 550,140 340,261 130,140" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.72)" />
            <polygon
              className="s-area"
              points="224.5,121.9 285.4,120.6 300.1,146 375.7,136.4 394.6,159.3 472.3,148.5 340,224.7 193,140"
              fill="url(#hl-area)"
            />
            <polyline
              className="s-draw"
              points="224.5,121.9 285.4,120.6 300.1,146 375.7,136.4 394.6,159.3 472.3,148.5"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth={1.6}
              strokeLinejoin="round"
            />
            <circle className="s-endpoint" cx={472.3} cy={148.5} r={3.5} fill={ACCENT} stroke="#fff" />
            <text transform="matrix(0.866,-0.5,0.866,0.5,370,44)" fontSize={11} fill="#FFFFFF">
              Ask · checked against Gold
            </text>
          </g>
        </g>

        <g fill="#FFFFFF">
          <circle cx={20} cy={440} r={3} />
          <circle cx={660} cy={440} r={3} />
          <circle cx={340} cy={199} r={2.5} />
          <circle cx={340} cy={625} r={3} />
        </g>
      </svg>
    </div>
  );
}
