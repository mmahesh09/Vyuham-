import type { Metadata } from "next";
import Link from "next/link";

import { COMING_SOON, INTEGRATIONS } from "@/components/marketing/integrations";
import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { SITE_URL } from "@/lib/site";

const TITLE = "Integrations: PostgreSQL, MySQL, SQL Server, Redshift, Excel and CSV";
const DESCRIPTION =
  "Connect PostgreSQL, MySQL and MariaDB, SQL Server and Azure SQL, or Amazon Redshift to Vyuham read-only, or upload Excel and CSV files. Sync only the rows that changed.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/integrations" },
  openGraph: { type: "website", url: "/integrations", title: TITLE, description: DESCRIPTION },
};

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
                Four databases and your spreadsheets, read-only.
              </h1>
              <p className="s-lead">
                Connect where your data already lives. Vyuham reads it, never writes to it, and syncs only the rows that
                changed.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="dbs-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="dbs-title" className="s-h2 s-gap-head">
              Databases
            </h2>
            <ul className="s-rows">
              {INTEGRATIONS.map((db) => (
                <li key={db.slug}>
                  <p className="s-rows__t">
                    <Link href={`/integrations/${db.slug}`} className="s-link">
                      {db.name}
                    </Link>
                    {db.status === "beta" && <span className="s-tag ml-3">Beta</span>}
                  </p>
                  <p className="s-rows__d">{db.lead}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="soon-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="soon-title" className="s-h2 col-span-12 lg:col-span-5">
              Coming soon
            </h2>
            <div className="col-span-12 lg:col-start-7 lg:col-span-6 s-stack-md">
              <p className="s-body">
                Not ready yet: {COMING_SOON.map((c) => c.name).join(", ")}. The most requested get
                built first.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="files-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="files-title" className="s-h2 col-span-12 lg:col-span-5">
              Excel and CSV files
            </h2>
            <div className="col-span-12 lg:col-start-7 lg:col-span-6 s-stack-md">
              <p className="s-lead">No database yet? Upload a spreadsheet and ask your first question about it.</p>
              <p className="s-body">
                CSV, Excel (.xlsx), JSON and Parquet files work, up to 10 MB each during the beta. Uploaded files become datasets like any synced table, so they work with dashboards, the SQL Workbench and
                pipelines, and can be joined with database tables.
              </p>
            </div>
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
              <p className="s-body">
                Running Airflow, Airbyte or cron already? They can call one secret URL to refresh your datasets when
                your own jobs finish.
              </p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter close={<FooterCta place="integrations" title="Connect a database and ask your first question." />} />
    </div>
  );
}
