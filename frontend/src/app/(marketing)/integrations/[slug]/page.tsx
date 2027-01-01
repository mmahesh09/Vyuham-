import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BETA_ROW_LIMIT, INTEGRATIONS, SHARED_FACTS, integrationBySlug } from "@/components/marketing/integrations";
import { JsonLd, breadcrumbs, faqPage } from "@/components/marketing/json-ld";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { openGraph } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return INTEGRATIONS.map((i) => ({ slug: i.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const db = integrationBySlug((await params).slug);
  if (!db) return {};
  const path = `/integrations/${db.slug}`;
  return {
    title: db.metaTitle,
    description: db.description,
    alternates: { canonical: path },
    openGraph: openGraph(path, db.metaTitle, db.description),
  };
}

export default async function IntegrationPage({ params }: { params: Promise<{ slug: string }> }) {
  const db = integrationBySlug((await params).slug);
  if (!db) notFound();
  const others = INTEGRATIONS.filter((i) => i.slug !== db.slug);

  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            breadcrumbs([
              ["Home", "/"],
              ["Integrations", "/integrations"],
              [db.name, `/integrations/${db.slug}`],
            ]),
            faqPage(db.faq),
          ],
        }}
      />
      <SiteHeader />
      <main className="flex-1">
        <section aria-labelledby="db-title" className="s-hero">
          <div className="s-container s-stack-xl">
            <nav aria-label="Breadcrumb" className="s-caption">
              <Link href="/integrations" className="s-link">
                Integrations
              </Link>{" "}
              / {db.name}
            </nav>
            <StatusBadge status={db.status === "beta" ? "beta" : "available"} />
            <h1 id="db-title" className="s-h1 s-h1--s">
              {db.headline}
            </h1>
            {db.status === "beta" && <p className="s-body">This connector is in beta: you can connect it now, but it hasn&apos;t passed our automated tests on a real server yet.</p>}
            <div className="s-grid">
              <p className="s-lead col-span-12 lg:col-span-6">{db.lead}</p>
              <div className="col-span-12 lg:col-start-8 lg:col-span-5 s-stack-md">
                <div className="s-actions">
                  <Link href="/signup" className="s-btn s-btn--primary">
                    Connect {db.name}
                  </Link>
                  <Link href="/try" className="s-btn s-btn--ghost">
                    Try the sample data
                  </Link>
                </div>
                <p className="s-terms">Free during the beta. No card needed.</p>
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="how-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="how-title" className="s-h2 s-gap-head">
              How the {db.name} connection works
            </h2>
            <dl className="s-rows">
              {[...db.facts, ...SHARED_FACTS].map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="setup-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-md">
              <h2 id="setup-title" className="s-h2">
                What you need to connect
              </h2>
              <p className="s-body">
                In Vyuham, open Connections, choose {db.name}, fill in these details and test the connection. Then pick the
                tables to sync.
              </p>
            </div>
            <ol className="s-list s-list--plain col-span-12 lg:col-start-7 lg:col-span-6">
              {db.setup.map((step) => (
                <li key={step}>
                  <p className="s-body">{step}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="notes-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="notes-title" className="s-h2 col-span-12 lg:col-span-5">
              Good to know
            </h2>
            <ul className="s-list s-list--plain col-span-12 lg:col-start-7 lg:col-span-6">
              {[
                ...db.notes,
                `During the beta one read brings across up to ${BETA_ROW_LIMIT} rows. A bigger table needs an incremental sync.`,
              ].map((note) => (
                <li key={note}>
                  <p className="s-body">{note}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="faq-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="faq-title" className="s-h2 col-span-12 lg:col-span-4">
              {db.name} questions
            </h2>
            <div className="s-faq col-span-12 lg:col-span-8">
              {db.faq.map(({ q, a }) => (
                <details key={q}>
                  <summary>
                    {q}
                    <Plus aria-hidden />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="more-title" className="s-section--s s-rule">
          <div className="s-container s-stack-md">
            <h2 id="more-title" className="s-h3">
              Other databases
            </h2>
            <p className="s-body">
              {others.map((o, i) => (
                <span key={o.slug}>
                  {i > 0 && (i === others.length - 1 ? " and " : ", ")}
                  <Link href={`/integrations/${o.slug}`} className="s-link">
                    {o.name}
                  </Link>
                </span>
              ))}
              . Or upload Excel and CSV files, and see{" "}
              <Link href="/product/data-engineering" className="s-link">
                what engineers build
              </Link>{" "}
              and{" "}
              <Link href="/product/analytics" className="s-link">
                what analysts ask
              </Link>{" "}
              once the data is in.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter close={<FooterCta place={`integration:${db.slug}`} title={`Connect ${db.name} and ask your first question.`} />} />
    </div>
  );
}
