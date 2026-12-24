import "./apple-backdrop.css";

const W = 2400;

/** A block on the floor: tile column `u` and row `v` from the centre (both odd or both even), height, and tone. */
type Block = [u: number, v: number, h: number, tone?: "hot" | "warm"];

const HERO: Block[] = [
  [-12, -8, 90], [-10, -6, 150], [-13, -5, 60, "warm"], [-9, -5, 40], [-11, -3, 110], [-8, -2, 70, "warm"], [-12, 0, 170], [-10, 0, 50],
  [-9, 1, 96, "hot"], [-13, 1, 40], [-11, 3, 64], [-7, 3, 30], [-5, 3, 44, "warm"], [-8, 4, 84],
  [12, -8, 130, "warm"], [10, -8, 50], [11, -5, 90], [9, -5, 140], [13, -3, 60], [8, -2, 46], [10, -2, 110, "hot"], [12, 0, 40],
  [9, 1, 60], [11, 1, 150], [7, 3, 90, "warm"], [13, 3, 80], [5, 3, 26], [10, 4, 50],
];
const SIDES: Block[] = [
  [-13, -3, 90], [-11, -1, 150], [-12, 0, 60, "warm"], [-9, -1, 40], [-10, 2, 80, "hot"], [-8, 2, 50], [-12, 4, 120], [-9, 5, 60, "warm"],
  [13, -3, 60, "warm"], [11, -3, 110], [9, -1, 60], [12, 0, 150], [10, 2, 46], [8, 2, 90, "warm"], [11, 3, 70], [9, 5, 110, "hot"], [12, 6, 60],
];
const FIELDS = { hero: HERO, sides: SIDES };

const LINES = Array.from({ length: 41 }, (_, i) => (i - 20) * 80)
  .map((c) => `M-1200 ${c - 600 + 40}L1200 ${c + 600 + 40}M-1200 ${c + 600 + 40}L1200 ${c - 600 + 40}`)
  .join("");

/** Pulses running along the floor's lines towards the centre: where each track starts, and which way it slopes. */
const TRACKS = [
  { x: -1040, y: -440, down: true },
  { x: -1120, y: 160, down: false },
  { x: 1040, y: -480, down: true },
  { x: 1120, y: 200, down: false },
  { x: -960, y: -80, down: true },
];

/** The floor the platform stands on: a tiled plane with raised blocks. Its middle is `left: 50%` and `top: --y`. */
export function Floor({ field, pulses = false }: { field: keyof typeof FIELDS; pulses?: boolean }) {
  return (
    <div className={`a-floor a-floor--${field}`} aria-hidden>
      <svg width={W} height={1400} viewBox="-1200 -900 2400 1400">
        <path className="a-floor__lines" d={LINES} />
        {[...FIELDS[field]]
          .sort((a, b) => a[1] - b[1])
          .map(([u, v, h, tone = "base"], i) => {
            const [x, y] = [u * 80, v * 40];
            return (
              <g key={`${u},${v}`} className={`a-block a-block--${tone}`} style={{ "--i": i % 9 } as React.CSSProperties}>
                <path d={`M${x - 80} ${y - h}l80 40v${h}l-80 -40z`} />
                <path d={`M${x + 80} ${y - h}l-80 40v${h}l80 -40z`} />
                <path d={`M${x} ${y - h - 40}l80 40l-80 40l-80 -40z`} />
              </g>
            );
          })}
      </svg>
      {pulses &&
        TRACKS.map(({ x, y, down }, i) => (
          <i
            key={i}
            style={{ "--x": `${1200 + x}px`, "--ty": `${900 + y}px`, "--a": `${(x < 0 ? 0 : 180) + (down === x < 0 ? 26.565 : -26.565)}deg`, "--i": i } as React.CSSProperties}
          />
        ))}
    </div>
  );
}
