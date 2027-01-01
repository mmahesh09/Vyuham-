import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd, breadcrumbs, webPage } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { ProductDemo } from "@/features/demo/product-demo";
import { openGraph } from "@/lib/site";

import "@/components/marketing/light-home.css";
import "./try.css";

const TITLE = "Interactive demo on sample data, no sign-up";
const DESCRIPTION =
  "Ask questions about a sample shop's 5,475 orders. Each answer is worked out in your browser and shows its chart, the rows it used, the SQL and the checks.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/try" },
  openGraph: openGraph("/try", TITLE, DESCRIPTION),
};

/** What the video shows, in order. Its source is docs/demo/product-video. */
const VIDEO = [
  "3.2M, the revenue from direct orders in the sample shop. Where does that number come from?",
  "Connect your database. Vyuham reads the tables you pick and never writes to them.",
  "Ask in plain English: revenue by channel. The chart shows direct orders bring in 41% of the total.",
  "Open the rows behind it: 2,305 direct orders add up to that 3.2M. Or read the SQL.",
  "Clean the data first with a pipeline that can stop when a quality check fails.",
  "Share the result with your team on a dashboard.",
];

export default function TryPage() {
  return (
    <div className="d-home t-page">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/try", "Interactive demo", DESCRIPTION), breadcrumbs([["Home", "/"], ["Interactive demo", "/try"]])] }} />
      <a href="#demo" className="d-skip">
        Skip to the demo
      </a>
      <SiteHeader />
      <main>
        <header className="d-in t-head">
          <h1 className="d-h1">Ask it something.</h1>
          <p className="d-lead">
            This is a sample shop with 5,475 orders. Type a question, press a bar to see its rows, then read the SQL and the checks. Every
            answer is worked out from those rows as you ask.
          </p>
        </header>
        <section id="demo" aria-label="Product demo" className="d-in t-demo">
          <ProductDemo />
        </section>
        <section id="video" aria-labelledby="video-title" className="d-in t-video">
          <h2 id="video-title" className="d-h2">
            Vyuham in 60 seconds
          </h2>
          <video controls muted playsInline preload="none" poster="/demo/vyuham-60s.webp" width={1920} height={1080} aria-describedby="video-text">
            <source src="/demo/vyuham-60s.mp4" type="video/mp4" />
          </video>
          <details>
            <summary>Read it instead. The video has no sound.</summary>
            <ol id="video-text">
              {VIDEO.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </details>
        </section>
        <section aria-labelledby="own-title" className="d-in t-own">
          <h2 id="own-title" className="d-h2">
            In your own workspace
          </h2>
          <div>
            <p>
              The demo reads one table by a fixed set of rules. An account adds your own files and databases, joins between tables, dashboards you can
              share, and pipelines that clean the data first.
            </p>
            <p>
              Connections are read-only. The{" "}
              <Link href="/docs/security" className="s-link">
                security overview
              </Link>{" "}
              says what is stored and what isn&apos;t offered yet.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
