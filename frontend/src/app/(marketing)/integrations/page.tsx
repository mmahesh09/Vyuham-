import type { Metadata } from "next";
import Link from "next/link";

import { CATEGORIES, CONNECTORS, INTEGRATIONS } from "@/components/marketing/integrations";
import { IntegrationsBrowser, type IntegrationCard } from "@/components/marketing/integrations-browser";
import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { byStatus } from "@/features/connectors/status";
import { SITE_URL } from "@/lib/site";

const TITLE = "Integrations: PostgreSQL, MySQL, SQL Server, Redshift, Excel and CSV";
const DESCRIPTION =
  "Connect PostgreSQL, MySQL and MariaDB, SQL Server and Azure SQL, or Amazon Redshift to Vyuham read-only, or bring Excel, CSV and Google Sheets. Search every connector and request the next one.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/integrations" },
  openGraph: { type: "website", url: "/integrations", title: TITLE, description: DESCRIPTION },
};

/** Only what a card shows, so the page doesn't send the whole catalog twice. */
const CARDS: IntegrationCard[] = byStatus(CONNECTORS).map(({ id, name, category, status, description }) => ({ id, name, category, status, description }));
const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const HOSTS = "Supabase, Neon, Google Cloud, DigitalOcean, Render, Railway, Vultr or your own server";

export default function IntegrationsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            breadcrumbs([
              ["Home", "/"],
              ["Integrations", "/integrations"],
            ]),
            {
              "@type": "ItemList",
              itemListElement: INTEGRATIONS.map((db, i) => ({
                "@type": "ListItem",
                position: i + 1,
                name: db.name,
                url: `${SITE_URL}/integrations/${db.slug}`,
              })),
            },
          ],
        }}
      />
      <SiteHeader />
      <main className="flex-1">
        <section aria-labelledby="int-title" className="s-hero">
          <div className="s-container">
            <div className="s-stack-lg s-measure">
              <h1 id="int-title" className="s-h1 s-h1--s">
                {NUMBERS[INTEGRATIONS.length] ?? INTEGRATIONS.length} databases and your spreadsheets, read-only.
              </h1>
              <p className="s-lead">
                Connect where your data already lives. Vyuham reads it, never writes to it, and syncs only the rows that
                changed. Files and public links work too.
              </p>
            </div>
          </div>
        </section>

        <section id="all" aria-labelledby="all-title" className="s-pad-bottom">
          <div className="s-container">
            <h2 id="all-title" className="visually-hidden">
              All integrations
            </h2>
            <IntegrationsBrowser categories={CATEGORIES} connectors={CARDS} />
            <p className="s-small mt-[var(--space-xl)]">
              “On request” means it isn&apos;t built and has no date. The most requested get built first. Already have an
              account? Ask in your{" "}
              <Link href="/connections/store" className="s-link">
                connector store
              </Link>
            </p>
          </div>
        </section>

        <section aria-labelledby="files-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="files-title" className="s-h2 col-span-12 lg:col-span-5">
              No database? Bring a file or a link.
            </h2>
            <ul className="s-rows col-span-12 lg:col-start-7 lg:col-span-6">
              <li>
                <p className="s-rows__t">Uploads</p>
                <p className="s-rows__d">CSV, Excel (.xlsx), JSON and Parquet files, up to 10 MB each during the beta.</p>
              </li>
              <li>
                <p className="s-rows__t">Public file links</p>
                <p className="s-rows__d">Paste the address of a file anyone can open, and Vyuham reads it from there.</p>
              </li>
              <li>
                <p className="s-rows__t">Google Sheets shared by link</p>
                <p className="s-rows__d">Set the sheet to “Anyone with the link”, then paste its address. Private sheets can&apos;t be read yet.</p>
              </li>
            </ul>
          </div>
        </section>

        <section aria-labelledby="hosts-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="hosts-title" className="s-h2 col-span-12 lg:col-span-5">
              Wherever it&apos;s hosted
            </h2>
            <div className="col-span-12 lg:col-start-7 lg:col-span-6 s-stack-md">
              <p className="s-body">
                Hosted databases work when they accept connections from the internet: {HOSTS}. These hosts are examples,
                not partners.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="around-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="around-title" className="s-h2 col-span-12 lg:col-span-5">
              Models and tools around your data
            </h2>
            <ul className="s-rows col-span-12 lg:col-start-7 lg:col-span-6">
              <li id="ai-providers" className="s-anchor">
                <p className="s-rows__t">AI model providers</p>
                <p className="s-rows__d">
                  Vyuham works with Claude, made by Anthropic. AI is off on the hosted service today. Read{" "}
                  <Link href="/docs/ai-data-flow" className="s-link">
                    what each feature will send
                  </Link>{" "}
                  before it opens.
                </p>
              </li>
              <li id="developer-tools" className="s-anchor">
                <p className="s-rows__t">Developer tools</p>
                <p className="s-rows__d">
                  Running Airflow, Airbyte or cron already? They can call one secret URL to refresh your datasets when
                  your own jobs finish. Alerts can{" "}
                  <Link href="/docs/dashboards-and-alerts#set-an-alert" className="s-link">
                    call a webhook
                  </Link>{" "}
                  of yours.
                </p>
              </li>
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter close={<FooterCta place="integrations" title="Connect a database and ask your first question." />} />
    </div>
  );
}
