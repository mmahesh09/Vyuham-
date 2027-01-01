import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd, breadcrumbs, webPage } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { HelpSearch } from "@/features/help/help-search";
import { findTopic, HELP_TOPICS, inTopic } from "@/features/help/topics";
import { publicGet, type HelpSummary } from "@/lib/public-api";
import { openGraph } from "@/lib/site";

const TITLE = "Help center: data, dashboards and pipelines";
const DESCRIPTION =
  "Answers to common questions about uploading data, dashboards, pipelines, dynamic tables, governance, sharing and your account.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/help" },
  openGraph: openGraph("/help", TITLE, DESCRIPTION),
};

type Props = { searchParams: Promise<{ topic?: string }> };

export default async function HelpIndex({ searchParams }: Props) {
  const topic = findTopic((await searchParams).topic);
  const all = (await publicGet<HelpSummary[]>("/kb")) ?? [];
  const articles = topic ? all.filter((a) => inTopic(a, topic)) : all;
  // Group by first tag so the page reads like a table of contents.
  const groups = new Map<string, HelpSummary[]>();
  for (const a of articles) {
    const key = a.tags[0] ?? "general";
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/help", "Help center", DESCRIPTION, "CollectionPage"), breadcrumbs([["Home", "/"], ["Help center", "/help"]])] }} />
      <SiteHeader />
      <main className="flex-1">
        <header className="s-hero">
          <div className="s-container s-grid items-end">
            <div className="col-span-12 lg:col-span-7 s-stack-lg">
              <h1 className="s-h1 s-h1--s">{topic ? topic.title : "How can we help?"}</h1>
              <p className="s-lead">
                {topic ? topic.text : "Every answer here started as a real question from a customer."} If yours isn&apos;t
                covered,{" "}
                <Link href="/support-center#contact" className="s-link">
                  send us a request
                </Link>
                .
              </p>
            </div>
            <div className="col-span-12 lg:col-start-9 lg:col-span-4">
              <HelpSearch />
            </div>
          </div>
        </header>

        <div className="s-container s-section--s s-rule">
          <nav aria-label="Help topics" className="s-gap-head flex flex-wrap gap-[var(--space-xs)]">
            <TopicChip href="/help" active={!topic}>
              All
            </TopicChip>
            {HELP_TOPICS.map((t) => (
              <TopicChip key={t.id} href={`/help?topic=${t.id}`} active={topic?.id === t.id}>
                {t.title}
              </TopicChip>
            ))}
          </nav>

          {articles.length === 0 ? (
            <div className="s-one items-start">
              {topic ? (
                <>
                  <p className="s-body">No articles in this topic yet.</p>
                  <p className="s-body">
                    <Link href="/help" className="s-link">
                      See all articles
                    </Link>{" "}
                    or{" "}
                    <Link href="/support-center#contact" className="s-link">
                      ask us directly
                    </Link>
                    .
                  </p>
                </>
              ) : (
                <p className="s-body">
                  The first articles are being written.{" "}
                  <Link href="/support-center#contact" className="s-link">
                    Ask us directly
                  </Link>{" "}
                  in the meantime.
                </p>
              )}
            </div>
          ) : (
            <div className="s-cols">
              {[...groups.entries()].map(([tag, list]) => (
                <section key={tag} id={tag} className="s-anchor s-stack-md">
                  <h2 className="s-h3">{tag.charAt(0).toUpperCase() + tag.slice(1)}</h2>
                  <ul className="s-list s-list--plain">
                    {list.map((a) => (
                      <li key={a.id}>
                        <div className="s-stack-2xs">
                          <Link href={`/help/${a.slug}`} className="s-item s-link-quiet">
                            {a.title}
                          </Link>
                          {a.summary && <p className="s-body">{a.summary}</p>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          <aside className="s-mt-3xl s-one flex-row flex-wrap items-center justify-between">
            <div className="s-stack-2xs">
              <p className="s-item">Something not working right now?</p>
              <p className="s-body">Check the live system status before you dig in.</p>
            </div>
            <div className="s-actions">
              <Link href="/status" className="s-btn s-btn--ghost">
                Check system status
              </Link>
              <Link href="/support-center" className="s-btn s-btn--ghost">
                Open the support center
              </Link>
            </div>
          </aside>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function TopicChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className="s-chip">
      {children}
    </Link>
  );
}
