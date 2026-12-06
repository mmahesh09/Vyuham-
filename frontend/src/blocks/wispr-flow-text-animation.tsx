"use client";

import { useReducedMotion } from "motion/react";
import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * Text that runs along a curve, from the Aceternity "Wispr Flow" block: a long, untidy sentence
 * drifts in from the top-left and down to the bottom-right corner, where `children` (the tidy
 * result) sits. The block's path editor is left out. With reduced motion the text holds still.
 */
const VIEW_W = 1048;
const VIEW_H = 594;
// The block's default curve: a loop through the middle, ending low on the right.
const PATH_D =
  "M0.598 50.925C17.461 143.297 97.852 293.141 284.508 353.548C440.828 399.056 583.839 294.067 500.618 184.749C417.397 75.431 238.217 282.098 499.258 441.668C551.913 477.802 817.468 561.26 1046.43 565.235";

export function TextFlow({
  text,
  speed = 25,
  fontSize = 15,
  className,
  children,
}: {
  text: string;
  /** 5 to 60; higher is faster. */
  speed?: number;
  fontSize?: number;
  className?: string;
  /** What the text turns into, placed at the end of the curve. */
  children?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const curveId = `flow-${useId().replace(/:/g, "")}`;

  return (
    <div className={cn("relative w-full", className)}>
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} fill="none" className="block h-auto w-full" aria-hidden>
        <path id={curveId} d={PATH_D} stroke="var(--line-strong)" strokeWidth={1} />
        <text x="0" style={{ fontSize }} className="fill-muted">
          <textPath href={`#${curveId}`} className="[baseline-shift:-20%]">
            {text}
          </textPath>
          {!reduce && <animate attributeName="x" dur={`${65 - speed}s`} values="-2000;0" repeatCount="indefinite" />}
        </text>
      </svg>
      {children}
    </div>
  );
}

export default TextFlow;
