"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { GridBackground } from "@/components/marketing/grid-background";
import { LazyMount } from "@/components/marketing/lazy-mount";
import { SectionHead } from "@/components/marketing/section-head";
import type { ParticleAgentState } from "@/components/ui/particle-agent";

// WebGL, client-only, loaded when the section comes near the viewport.
const ParticleAgent = dynamic(
  () => import("@/components/ui/particle-agent").then((m) => m.ParticleAgent),
  { ssr: false },
);

/**
 * A pipeline run, played on a loop: the figure reviews while rows are read into Bronze, analyses through the
 * Silver steps, streams while Gold is written, then rests (head following the cursor) before the next run.
 */
const RUN: [ParticleAgentState, number][] = [
  ["idle", 4000],
  ["review", 2500],
  ["analyse", 2500],
  ["streaming", 2000],
];

const HEIGHT = "clamp(360px, 40vw, 520px)";

function RunFigure() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setStep((s) => (s + 1) % RUN.length), RUN[step][1]);
    return () => clearTimeout(timer);
  }, [step]);

  return <ParticleAgent state={RUN[step][0]} accent className="relative h-full w-full" />;
}

/** Homepage: what Data Engineering does with your sources, with the particle figure playing a pipeline run. */
export function DataFlowSection() {
  return (
    <section id="flow" aria-labelledby="flow-title" className="s-section s-rule s-anchor s-gridded">
      <GridBackground cells="sides" />
      <div className="s-container">
        <SectionHead
          id="flow-title"
          label="Data Engineering"
          body="Vyuham copies each source as it is, cleans it in Silver and publishes Gold tables your teams can rely on. Each sync saves a version of the dataset, and the lineage graph shows which dashboards read it."
        >
          From raw tables to trusted ones
        </SectionHead>
        <LazyMount minHeight={HEIGHT}>
          <div style={{ height: HEIGHT }}>
            <RunFigure />
          </div>
        </LazyMount>
      </div>
    </section>
  );
}
