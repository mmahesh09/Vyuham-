import "./grid-background.css";

/** [column from the page centre, row, orange?]. Columns and rows are grid squares. */
type Cell = [col: number, row: number, accent?: 1];

/**
 * Where squares light up, chosen so none sits behind a section's text:
 * - split: heading left, intro right, so the gap between them, the top row and the page edges
 * - open, open2: heading left, nothing right, so the whole right side (two patterns, for neighbouring sections)
 * - sides: heading as in split, then a centred picture, so both sides of it
 * - below: a short heading on the left with a list beside it, so the space under the heading
 */
const CELLS = {
  split: [[-9, 0], [-1, 0, 1], [0, 2], [1, 1], [0, 4, 1], [5, 0], [9, 0, 1], [-5, 0], [-12, 2], [11, 3], [-13, 4, 1], [12, 1]],
  open: [[-7, 0], [1, 1], [2, 3, 1], [4, 0], [4, 2], [6, 1, 1], [7, 3], [8, 0], [9, 2], [11, 1, 1], [-12, 3]],
  open2: [[9, 0, 1], [3, 0], [5, 1], [10, 1], [7, 2, 1], [2, 2], [4, 3], [9, 3], [6, 0], [-3, 0, 1], [12, 2]],
  sides: [[-8, 0], [0, 1, 1], [0, 3], [6, 0], [-10, 6], [-8, 8, 1], [-6, 7], [-9, 10], [-5, 10], [5, 7], [7, 6], [8, 9, 1], [6, 11], [10, 8], [4, 9]],
  below: [[-10, 4, 1], [-8, 5], [-9, 7], [-6, 4], [-7, 6, 1], [-10, 6], [-8, 0], [-5, 0, 1]],
} satisfies Record<string, Cell[]>;

/**
 * The animated grid behind a homepage section: hairlines like an empty table, squares that fill in and clear
 * one after another, and a short orange line that runs along a row. CSS only, and still with reduced motion.
 * The parent needs the `s-gridded` class.
 */
export function GridBackground({ cells = "split" }: { cells?: keyof typeof CELLS }) {
  return (
    <div className={`s-gridbg s-gridbg--${cells}`} aria-hidden>
      {CELLS[cells].map(([col, row, accent], i) => (
        <span
          key={`${col},${row}`}
          className={`s-gridbg__cell${accent ? " s-gridbg__cell--accent" : ""}${row === 0 ? " s-gridbg__cell--top" : ""}`}
          style={{ "--col": col, "--row": row, "--i": (i * 5) % 13 } as React.CSSProperties}
        />
      ))}
      <span className="s-gridbg__run" />
    </div>
  );
}
