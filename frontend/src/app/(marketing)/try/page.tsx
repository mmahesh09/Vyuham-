import { FileSpreadsheet, MessageSquareText, Share2, Workflow } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LazyFilterDemo, LazyStoryFeed, LazySyncCard } from "@/components/marketing/lazy-demos";
import { ColumnsShot } from "@/components/marketing/product-shots";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { TryAsk, type TryQuestion } from "@/components/marketing/try-ask";

export const metadata: Metadata = {
  title: "Try it with sample data, no sign-up",
  description:
    "See how Vyuham answers plain-English questions about business data. Pick a question and get a one-line answer with a chart, using sample data. No sign-up needed. Pipelines, SQL and governance open with a free account.",
  alternates: { canonical: "/try" },
};

const QUESTIONS: TryQuestion[] = [
  {
    q: "Revenue by month",
    answer: "Total revenue is up 27% in October.",
    panel: <LazyStoryFeed />,
  },
  {
    q: "Revenue over the last 30 days",
    answer: "Here is daily revenue for the last 30 days. Switch the range to compare.",
    panel: <LazyFilterDemo />,
  },
  {
    q: "Orders per day",
    answer: "Here are orders per day, from an orders table that syncs with your database.",
    panel: <LazySyncCard />,
  },
];

const STEPS = [
  { icon: FileSpreadsheet, title: "Upload a file", text: "Excel or CSV, or connect PostgreSQL or MySQL. Column types are labelled for you." },
  { icon: MessageSquareText, title: "Ask in plain English", text: "Type something like “Top 5 customers by revenue”." },
  { icon: Share2, title: "Save and share", text: "Pin answers to a dashboard and send a read-only link." },
  { icon: Workflow, title: "Build what feeds it", text: "Clean and join tables with a pipeline, or keep a query fresh as a dynamic table." },
];

export default function TryPage() {
  return (
    <div className="theme-dark dark flex min-h-screen flex-col">
      <SiteNav variant="bar" />

      <main className="flex-1">
        <section aria-labelledby="try-title" className="s-hero s-hero--gap">
          <div className="s-container s-grid items-end">
            <h1 id="try-title" className="s-h1 s-h1--s col-span-12 lg:col-span-7">
              Ask a spreadsheet. See what comes back.
            </h1>
            <div className="col-span-12 lg:col-start-9 lg:col-span-4 s-stack-md">
              <p className="s-body">
                This is a small online shop&apos;s sales data. Pick a question below to see the one-line answer and the chart
                that comes with it. The sample shows the asking side; pipelines, SQL and governance open with a free account.
              </p>
              <p className="s-terms">Sample data, no sign-up.</p>
            </div>
          </div>
        </section>

        <section aria-label="Ask the sample data" className="s-pad-bottom">
          <div className="s-container">
            <TryAsk questions={QUESTIONS} />
            <div className="s-mt-xl flex flex-wrap items-center gap-[var(--space-md)]">
              <Link href="/signup" className="s-btn s-btn--primary">
                Ask about your own data
              </Link>
              <span className="s-terms">Free account. No card needed.</span>
            </div>
          </div>
        </section>

        <section aria-labelledby="reads-title" className="s-section s-rule">
          <div className="s-container s-split s-split--wide">
            <div className="s-split__text s-stack-lg">
              <h2 id="reads-title" className="s-h2">
                It reads the file before you ask.
              </h2>
              <p className="s-lead">
                Numbers, dates, categories and text are labelled on upload, so your first question can already find the right
                columns.
              </p>
            </div>
            <div className="s-split__media min-w-0">
              <ColumnsShot />
            </div>
          </div>
        </section>

        <section aria-labelledby="own-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="own-title" className="s-h2 s-gap-head">
              Now try it with your own data.
            </h2>
            <ol className="s-steps s-steps--4">
              {STEPS.map((s) => (
                <li key={s.title}>
                  <h3 className="s-h3 flex items-center gap-[var(--space-sm)]">
                    <s.icon className="size-5 shrink-0 text-highlight" aria-hidden />
                    {s.title}
                  </h3>
                  <p className="s-body">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
