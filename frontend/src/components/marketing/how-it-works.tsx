import Image from "next/image";

import { GridBackground } from "@/components/marketing/grid-background";
import { RoleLens } from "@/components/marketing/role-lens";
import { SectionHead } from "@/components/marketing/section-head";

type Capture = { src: string; width: number; height: number };

/**
 * A real capture cropped to the part being talked about, across the full container so its text can be read.
 * Phones and tablets get a closer crop at a readable size that swipes sideways, instead of the whole screen shrunk.
 */
function WideShot({ name, alt, desktop, phone, compact }: {
  name: string;
  alt: string;
  desktop: Capture;
  phone: Capture;
  /** Shows more of the picture at once on a phone, for captures with large text. */
  compact?: boolean;
}) {
  return (
    <div className="s-wide__media">
      <div className="s-shot s-wide__desktop">
        <Image {...desktop} alt={alt} sizes="(min-width: 1440px) 1312px, 100vw" />
      </div>
      <div className={`s-shot s-wide__phone${compact ? " s-wide__phone--compact" : ""}`} role="region" aria-label={`${name}, scrolls sideways`} tabIndex={0}>
        <Image {...phone} alt={alt} sizes="(min-width: 880px) 100vw, 832px" />
      </div>
    </div>
  );
}

/**
 * Homepage: the whole product in three pictures. Each step is a short title, one line and the real screen,
 * so a visitor understands Vyuham by looking, not by reading.
 */
export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="s-section s-band s-anchor s-gridded">
      <GridBackground cells="open" />
      <div className="s-container">
        <SectionHead id="how-title" label="How it works">
          Build it. Ask it. Govern it.
        </SectionHead>

        <div className="s-wide" data-animate>
          <div className="s-wide__text s-stack-md">
            <p className="s-step-n">01 · Data Engineering</p>
            <h3 className="s-h3">Clean your data on a canvas</h3>
          </div>
          <p className="s-body s-wide__body">Pipelines turn raw tables into trusted ones and stop bad rows at a quality gate. A pipeline can merge new rows into Gold by key, or start when another one finishes.</p>
          <WideShot
            name="Pipeline canvas"
            alt="A pipeline on the Vyuham canvas: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table."
            desktop={{ src: "/product/pipeline-canvas.webp", width: 1799, height: 444 }}
            phone={{ src: "/product/pipeline-steps.webp", width: 1316, height: 428 }}
          />
        </div>

        <div className="s-wide s-mt-3xl" data-animate>
          <div className="s-wide__text s-stack-md">
            <p className="s-step-n">02 · Analytics & BI</p>
            <h3 className="s-h3">Ask what comes next</h3>
          </div>
          <p className="s-body s-wide__body">A line chart on a dashboard can show a forecast with its expected range and flag unusual points. When a number moves, Why shows which segments drove the change.</p>
          <WideShot
            name="Revenue forecast"
            alt="A revenue line in Vyuham from December 2025 to November 2026, continued as a dashed forecast for the next 6 months with a dotted 95% range."
            desktop={{ src: "/product/forecast.webp", width: 1760, height: 824 }}
            phone={{ src: "/product/forecast.webp", width: 1760, height: 824 }}
            compact
          />
        </div>

        <div className="s-split s-mt-3xl" data-animate>
          <div className="s-split__text s-stack-md">
            <p className="s-step-n">03 · Access and masking</p>
            <h3 className="s-h3">Each role sees only what it should</h3>
            <p className="s-body">Mask a column once. It stays masked in every query, dashboard, export and link, and the AI never sees its values.</p>
          </div>
          <div className="s-split__media">
            <RoleLens />
          </div>
        </div>
      </div>
    </section>
  );
}
