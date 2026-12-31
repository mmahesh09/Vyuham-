import type { Metadata } from "next";
import Link from "next/link";

import { DeveloperNav } from "@/components/marketing/developer-nav";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { getAllDocs, groupDocs } from "@/lib/docs";
import { SITE_NAME, SITE_URL } from "@/lib/site";

const TITLE = "Documentation: guides for the Vyuham data and AI platform";
const DESCRIPTION =
  "How to use Vyuham: upload or connect data, ask questions in plain English, build dashboards and alerts, run Bronze to Gold pipelines and set up roles and masking.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/docs" },
  openGraph: { type: "website", url: "/docs", title: TITLE, description: DESCRIPTION, siteName: SITE_NAME },
};

export default async function DocsIndex() {
  const docs = await getAllDocs();
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: TITLE,
    description: DESCRIPTION,
    url: `${SITE_URL}/docs`,
    hasPart: docs.map((d) => ({ "@type": "TechArticle", headline: d.title, url: `${SITE_URL}/docs/${d.slug}` })),
  };

  return (
    <div className="min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
      <SiteHeader />
      <DeveloperNav current="/docs" />
      <main>
        <header className="s-hero">
          <div className="s-container s-grid items-end">
            <h1 className="s-h1 s-h1--s col-span-12 lg:col-span-8">Documentation</h1>
            <div className="col-span-12 s-stack-md lg:col-span-4 lg:col-start-9">
              <p className="s-body">
                Everything you need to go from a spreadsheet or a database to answers your team can share. New here? Start
                with the{" "}
                <Link href="/docs/quickstart" className="s-link">
                  quickstart
                </Link>
                .
              </p>
            </div>
          </div>
        </header>

        <section aria-labelledby="all-docs" className="s-pad-bottom">
          <div className="s-container">
            <h2 id="all-docs" className="visually-hidden">
              All guides
            </h2>
            <ol className="s-posts">
              {groupDocs(docs).map(({ section, docs: items }) => (
                <li key={section}>
                  <p className="s-small font-display font-medium">{section}</p>
                  <ul className="s-doclist flex flex-col gap-[var(--space-lg)]">
                    {items.map((d) => (
                      <li key={d.slug} className="relative s-stack-2xs">
                        <h3 className="s-h3">
                          <Link href={`/docs/${d.slug}`} className="s-posts__link">
                            {d.title}
                          </Link>
                        </h3>
                        <p className="s-body">{d.description}</p>
                      </li>
                    ))}
                  </ul>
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
