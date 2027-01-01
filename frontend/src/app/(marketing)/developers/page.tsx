import type { Metadata } from "next";
import Link from "next/link";

import { DeveloperNav } from "@/components/marketing/developer-nav";
import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { NavFigure } from "@/components/marketing/nav-figure";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { StatusBadge } from "@/components/ui/status-badge";
import { FEATURES, type FeatureId } from "@/content/features";
import type { NavFigureKind } from "@/content/navigation";
import { CodeBlock } from "@/features/blog/code-block";
import { openGraph } from "@/lib/site";

const TITLE = "Developers: documentation, API reference and webhooks";
const DESCRIPTION = "Refresh Vyuham datasets from your own jobs, receive alerts on your own URL, and see which developer tools are planned.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/developers" },
  openGraph: openGraph("/developers", TITLE, DESCRIPTION),
};

const RESOURCES: { name: string; text: string; href: string; figure: NavFigureKind }[] = [
  { name: "Getting Started", text: "From an empty workspace to a first dashboard.", href: "/docs/quickstart", figure: "analytics" },
  { name: "Documentation", text: "Guides to connections, pipelines, dashboards, roles and security.", href: "/docs", figure: "guide" },
  { name: "API Reference", text: "The one public endpoint, with examples in curl, Python and JavaScript.", href: "/docs/api-reference", figure: "api" },
  { name: "Webhooks", text: "The JSON an alert sends, and the rules for your URL.", href: "/docs/webhooks", figure: "webhooks" },
  { name: "Changelog", text: "What changed in each release.", href: "/changelog", figure: "changelog" },
];

const TODAY: { feature: FeatureId; text: string; href: string; label: string }[] = [
  { feature: "refresh-hooks", text: "Your job calls one secret URL when new data has landed, and Vyuham refreshes the datasets you picked.", href: "/docs/api-reference", label: "API reference" },
  { feature: "alert-webhooks", text: "Vyuham posts to your URL, Slack or Teams when a number crosses the line you set.", href: "/docs/webhooks", label: "Webhook guide" },
];

const LATER: { feature: FeatureId; text: string }[] = [
  { feature: "rest-api", text: "Read datasets, ask questions and manage dashboards from your own code." },
  { feature: "python-sdk", text: "Vyuham from a script or a notebook." },
  { feature: "javascript-sdk", text: "Vyuham from a web app or a server." },
  { feature: "cli", text: "Vyuham from a terminal or a build job." },
];

export default function DevelopersPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [breadcrumbs([["Home", "/"], ["Developers", "/developers"]])] }} />
      <SiteHeader />
      <DeveloperNav current="/developers" />
      <main className="flex-1">
        <section aria-labelledby="dev-title" className="s-container dv-hero">
          <div className="s-stack-lg">
            <h1 id="dev-title" className="s-h1 s-h1--s">
              Connect Vyuham to the jobs you already run
            </h1>
            <p className="s-lead">Call it when new data lands. Have it call you when a number crosses the line.</p>
            <div className="s-actions">
              <TrackedLink place="developers" href="/signup" className="s-btn s-btn--primary">
                Get started free
              </TrackedLink>
              <Link href="/docs/api-reference" className="s-btn s-btn--ghost">
                Read the API reference
              </Link>
            </div>
          </div>
          <div className="dv-example">
            <p>The last line of your nightly job:</p>
            <CodeBlock tabIndex={0} aria-label="Example call" className="overflow-x-auto rounded-xl border border-line bg-surface p-5 pr-14 font-mono text-[13.5px] leading-[1.7] text-text">
              {'curl -fsS --retry 3 -X POST "$VYUHAM_HOOK"\n\n# 202 {"accepted": true}'}
            </CodeBlock>
          </div>
        </section>

        <section aria-labelledby="res-title" className="s-pad-bottom">
          <div className="s-container">
            <h2 id="res-title" className="visually-hidden">
              Developer resources
            </h2>
            <ul className="dv-cards">
              {RESOURCES.map(({ name, text, href, figure }) => (
                <li key={name}>
                  <Link href={href}>
                    <NavFigure kind={figure} />
                    <h3>{name}</h3>
                    <p>{text}</p>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="today-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="today-title" className="s-h2 col-span-12 lg:col-span-4">
              What you can build on today
            </h2>
            <ul className="s-later col-span-12 lg:col-start-6 lg:col-span-7">
              {TODAY.map(({ feature, text, href, label }) => (
                <li key={feature}>
                  <h3>{FEATURES[feature].name}</h3>
                  <StatusBadge feature={feature} />
                  <p>
                    {text}{" "}
                    <Link href={href} className="s-link">
                      {label}
                    </Link>
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="roadmap" aria-labelledby="roadmap-title" className="s-section s-rule s-anchor">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-4 s-stack-md">
              <h2 id="roadmap-title" className="s-h2">
                On the roadmap
              </h2>
              <p className="s-body">None of these exist yet, and they have no dates. Don&apos;t install a package that claims to be one of them.</p>
            </div>
            <ul className="s-later col-span-12 lg:col-start-6 lg:col-span-7">
              {LATER.map(({ feature, text }) => (
                <li key={feature}>
                  <h3>{FEATURES[feature].name}</h3>
                  <StatusBadge feature={feature} />
                  <p>{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter close={<FooterCta place="developers" title="Connect a database, then call the hook from your own job." />} />
    </div>
  );
}
