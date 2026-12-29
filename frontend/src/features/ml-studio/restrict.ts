import type { Modifier } from "@dnd-kit/core";

/** Cells move up and down only. */
export const restrictToVerticalAxis: Modifier = ({ transform }) => ({ ...transform, x: 0 });
