import type { Metadata } from "next";
import Link from "next/link";

import { ApproveButton } from "@/components/marketing/approve-button";
import { DotStage } from "@/components/marketing/dot-stage";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";

import "@/components/marketing/dot-stage.css";

export const metadata: Metadata = {
  title: "How your data falls into formation",
  description: "Follow rows from your own database through cleaning, checks and approval to an answer you can trust.",
  alternates: { canonical: "/story" },
  // A preview until it's decided whether this becomes the homepage.
  robots: { index: false, follow: false },
};

/** One entry per scene in lib/formations.ts, in order. Every figure is the sample workspace's own (light-home.tsx). */
const SCENES: { title: string; text: string; action?: React.ReactNode }[] = [
  {
    title: "Your data is everywhere. Bring it into formation.",
    text: "Vyuham connects read-only to the databases you run, helps you clean the tables, and answers questions in plain English with the rows it used.",
    action: <Start more={{ href: "/try", label: "Try sample data" }} />,
  },
  {
    title: "Start with the data you have",
    text: "Connect a database or drop in CSV, Excel, JSON or Parquet. Connections are read-only: rows come out for analysis, and Vyuham never writes back.",
  },
  {
    title: "Stop bad rows before the report",
    text: "Eight orders come in. One is a duplicate and two fail a check, so five go through. The rest wait at the quality gate where you can see them.",
  },
  {
    title: "Bronze, Silver, Gold",
    text: "Raw rows land in Bronze, clean ones move to Silver, and Gold holds the tables your dashboards and questions read.",
  },
  {
    title: "The AI drafts. You approve.",
    text: "Describe the table you need. Vyuham drafts the steps from your real tables and tests them, then waits for you.",
    action: <ApproveButton />,
  },
  {
    title: "Ask it like you’d ask a colleague",
    text: "Type “revenue by channel” and get a chart with the headline written for you: Direct leads with 41% of total revenue.",
  },
  {
    title: "Mask a column once",
    text: "It stays masked for that role in every query, dashboard, export and share link.",
  },
  {
    title: "Vyūha means formation",
    text: "Connect one table and ask it something. Free during the beta, no card needed.",
    action: <Start more={{ href: "/pricing", label: "Compare plans" }} />,
  },
];

function Start({ more }: { more: { href: string; label: string } }) {
  return (
    <div className="dot-scene__act">
      <Link href="/signup" className="s-btn s-btn--primary">
        Get started free
      </Link>
      <Link href={more.href} className="s-btn s-btn--ghost">
        {more.label}
      </Link>
    </div>
  );
}

export default function StoryPage() {
  return (
    <div className="dot-page">
      <DotStage />
      <SiteNav variant="bar" />
      <main>
        {SCENES.map(({ title, text, action }, i) => {
          const Title = i === 0 ? "h1" : "h2";
          return (
            <section key={title} data-scene={i} aria-labelledby={`scene-${i}`} className="dot-scene">
              <div className="dot-scene__text">
                <Title id={`scene-${i}`} className={i === 0 ? "s-h1 s-h1--s" : "dot-scene__title"}>
                  {title}
                </Title>
                <p className="s-lead">{text}</p>
                {action}
              </div>
            </section>
          );
        })}
      </main>
      <div className="dot-page__foot">
        <SiteFooter showCta={false} />
      </div>
    </div>
  );
}
