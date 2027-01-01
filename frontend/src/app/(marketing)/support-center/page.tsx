import { Mail, MessageSquareText, UserRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { JsonLd, breadcrumbs, webPage } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { StatusPill } from "@/components/marketing/support/system-status";
import { Skeleton } from "@/components/ui/skeleton";
import { HelpSearch } from "@/features/help/help-search";
import { HELP_TOPICS, inTopic, topicOf } from "@/features/help/topics";
import { ContactSupport, RecentRequests } from "@/features/support/support-center-panels";
import { publicGet, type HelpSummary, type StatusSummary } from "@/lib/public-api";
import { openGraph } from "@/lib/site";

export const revalidate = 60;

const TITLE = "Support center: help articles, status and contact";
const DESCRIPTION =
  "Get help with Vyuham: search the help center, browse topics, check live system status or send a request to the team.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/support-center" },
  openGraph: openGraph("/support-center", TITLE, DESCRIPTION),
};

const PROMISES = [
  { icon: UserRound, title: "A person reads every request", text: "No bots in the loop. Someone on the team looks at what you sent." },
  { icon: Mail, title: "Replies in the app and by email", text: "The whole conversation stays in one place, with an email when we answer." },
  { icon: MessageSquareText, title: "Details get you there faster", text: "What you tried, what you expected, and the dashboard or file it happened in." },
];

const LINKS = [
  ["Help center", "/help"],
  ["System status", "/status"],
  ["Privacy", "/privacy"],
  ["Terms", "/terms"],
] as const;

function ArticleRow({ a }: { a: HelpSummary }) {
  const category = topicOf(a)?.title ?? a.tags[0];
  return (
    <li>
      <div className="s-stack-2xs">
        <Link href={`/help/${a.slug}`} className="s-item s-link-quiet">
          {a.title}
        </Link>
        <p className="s-small">
          {category && <span className="capitalize">{category}</span>}
          {category && a.read_minutes ? ", " : null}
          {a.read_minutes ? `${a.read_minutes} min read` : null}
        </p>
      </div>
    </li>
  );
}

export default async function SupportCenterPage() {
  const [articles, popularRaw, status] = await Promise.all([
    publicGet<HelpSummary[]>("/kb"),
    publicGet<HelpSummary[]>("/kb/popular?limit=6"),
    publicGet<StatusSummary>("/status", 60),
  ]);
  const kb = articles ?? [];
  // "Popular" only when people have actually used articles; otherwise say what the list really is.
  const usage = popularRaw ?? [];
  const featured = usage.length > 0 ? usage : [...kb].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 6);

  return (
    <div className="theme-dark dark flex min-h-screen flex-col">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/support-center", "Support center", DESCRIPTION, "ContactPage"), breadcrumbs([["Home", "/"], ["Support center", "/support-center"]])] }} />
      <SiteNav variant="bar" />

      <main id="main" className="flex-1">
        {/* Search first, live status, and your open requests if you're signed in */}
        <section aria-labelledby="hero-title" className="s-hero">
          <div className="s-container s-grid items-end">
            <div className="col-span-12 lg:col-span-6 s-stack-lg">
              <h1 id="hero-title" className="s-h1">
                How can we help?
              </h1>
              <p className="s-lead">
                Search the guides, browse by topic, or tell us what&apos;s going on. We&apos;re happy to help.
              </p>
            </div>
            <div className="col-span-12 lg:col-start-8 lg:col-span-5 s-stack-md">
              <HelpSearch size="lg" suggestions={kb.length ? ["upload", "share link", "dates", "invite"] : []} />
              <StatusPill status={status} className="self-start" />
            </div>
          </div>
          <div className="s-container s-mt-xl">
            <RecentRequests />
          </div>
        </section>

        {/* Topics and articles, side by side */}
        <section aria-label="Browse help" className="s-section s-rule">
          <div className="s-container s-grid">
            <div id="topics" className="s-anchor col-span-12 lg:col-span-7 s-stack-lg">
              <h2 className="s-h2">Find answers by topic</h2>
              <ul className="s-list">
                {HELP_TOPICS.map((t) => {
                  const count = articles ? kb.filter((a) => inTopic(a, t)).length : null;
                  const Icon = t.icon;
                  return (
                    <li key={t.id}>
                      <Icon strokeWidth={1.5} aria-hidden />
                      <div className="s-stack-2xs">
                        <Link href={`/help?topic=${t.id}`} className="s-item s-link-quiet">
                          {t.title}
                        </Link>
                        <p className="s-body">
                          {t.text}
                          {count ? ` ${count} article${count === 1 ? "" : "s"}.` : null}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div id="articles" className="s-anchor col-span-12 lg:col-start-9 lg:col-span-4 s-stack-lg">
              <h2 className="s-h3">{usage.length ? "Popular articles" : "Recently updated"}</h2>
              {articles === null ? (
                <p className="s-body" role="status">
                  The help center isn&apos;t loading right now. Search above may still work, or{" "}
                  <a href="#contact" className="s-link">
                    contact us
                  </a>
                  .
                </p>
              ) : featured.length === 0 ? (
                <p className="s-body">
                  The first articles are being written.{" "}
                  <a href="#contact" className="s-link">
                    Ask the team directly
                  </a>{" "}
                  in the meantime.
                </p>
              ) : (
                <>
                  <ul className="s-list s-list--plain">
                    {featured.map((a) => (
                      <ArticleRow key={a.id} a={a} />
                    ))}
                  </ul>
                  <Link href="/help" className="s-link w-fit text-[15px]">
                    Browse all {kb.length} articles
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Still need help: the guided request */}
        <section id="contact" aria-labelledby="contact-title" className="s-section s-rule s-anchor">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-xl">
              <div className="s-stack-md">
                <h2 id="contact-title" className="s-h2">
                  Still need help? We&apos;re here.
                </h2>
                <p className="s-lead">
                  Tell us what&apos;s going on in three short steps. We&apos;ll point you to an article if one already answers it.
                </p>
              </div>
              <dl className="s-stack-lg">
                {PROMISES.map(({ icon: Icon, title, text }) => (
                  <div key={title} className="grid grid-cols-[20px_minmax(0,1fr)] gap-x-[var(--space-md)] gap-y-[var(--space-2xs)]">
                    <Icon className="mt-0.5 size-[18px] text-muted" strokeWidth={1.5} aria-hidden />
                    <dt className="s-item">{title}</dt>
                    <dd className="s-body col-start-2 m-0">{text}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="col-span-12 min-w-0 lg:col-start-7 lg:col-span-6">
              <Suspense fallback={<Skeleton className="h-[420px] rounded-[18px]" />}>
                <ContactSupport />
              </Suspense>
            </div>
          </div>
        </section>

        <nav aria-label="Support links" className="s-container">
          <ul className="s-legal s-legal--start">
            {LINKS.map(([label, href]) => (
              <li key={label}>
                <Link href={href}>{label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>

      <SiteFooter />
    </div>
  );
}
