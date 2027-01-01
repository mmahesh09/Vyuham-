import type { Metadata } from "next";
import Link from "next/link";

import { INTEGRATIONS } from "@/components/marketing/integrations";
import { IntegrationsBrowser } from "@/components/marketing/integrations-browser";
import { FaqSection, type Faq } from "@/components/marketing/faq-section";
import { JsonLd, breadcrumbs, faqPage } from "@/components/marketing/json-ld";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { directory, DIRECTORY_CATEGORIES } from "@/content/integrations-directory";
import { integrationStatuses } from "@/lib/integration-status";
import { openGraph, SITE_URL } from "@/lib/site";

const TITLE = "Integrations: PostgreSQL, MySQL, SQL Server, Excel";
const DESCRIPTION =
  "Connect PostgreSQL, MySQL, SQL Server or Amazon Redshift, or bring Excel, CSV and Google Sheets. See what works today and what is coming next.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/integrations" },
  openGraph: openGraph("/integrations", TITLE, DESCRIPTION),
};

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const HOSTS = "Supabase, Neon, Google Cloud, DigitalOcean, Render, Railway, Vultr or your own server";

const FAQ: Faq = [
  { q: "What databases does Vyuham support?", a: "PostgreSQL, MySQL, MariaDB, SQL Server and Azure SQL Database, plus Amazon Redshift in beta. All connections are read-only." },
  { q: "How does Vyuham bring data in?", a: "It copies the tables you choose once, then asks only for rows with a newer date or ID than the last one it has. New rows are added or matched to existing ones, and dashboards read the copy, not your database." },
  { q: "Can Vyuham work with Airflow or Airbyte?", a: "They can call a refresh hook, a secret URL, when their own job finishes, and Vyuham refreshes the datasets behind it. The hook works with anything that can send a web request. We haven't yet tested it with Airflow or Airbyte themselves." },
  { q: "Can it reach a database on a private network?", a: "Not today. The database has to accept connections from the internet, ideally only from the addresses you allow. A release for your own server is coming soon." },
  { q: "Are Snowflake, BigQuery and Databricks supported?", a: "Not yet; all three are coming soon. Until then, you can export a table as a file and upload it." },
];

export default async function IntegrationsPage() {
  const entries = directory(await integrationStatuses());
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
            faqPage(FAQ),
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
            <IntegrationsBrowser categories={DIRECTORY_CATEGORIES} entries={entries} />
            <p className="s-body mt-[var(--space-xl)]">
              Need something that isn&apos;t here?{" "}
              <Link href="/support-center#contact" className="s-link">
                Request an integration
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

        <FaqSection faq={FAQ} title="Integration questions" />
      </main>
      <SiteFooter close={<FooterCta place="integrations" title="Connect a database and ask your first question." />} />
    </div>
  );
}
