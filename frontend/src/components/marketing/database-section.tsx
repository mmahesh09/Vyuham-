import Link from "next/link";

import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";

/** Databases first, then the hosts they can run on. */
const DATABASES = new Set(["PostgreSQL", "MySQL", "MariaDB"]);
const LOGOS = [
  ...DATABASE_LOGOS.filter((l) => DATABASES.has(l.name)),
  ...DATABASE_LOGOS.filter((l) => !DATABASES.has(l.name)),
];

/**
 * Homepage section 2: what Vyuham connects to. A ruled grid of the databases and hosts in their brand colours
 * (Stripe's logo wall). Hosts are examples, never partners.
 */
export function DatabaseSection() {
  return (
    <section id="databases" aria-labelledby="databases-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <div className="s-head" data-animate>
          <h2 id="databases-title" className="s-h2">
            Connect the databases you already run.
          </h2>
          <p className="s-lead">
            Read-only connections to PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift, wherever they are
            hosted. Supabase, Neon, Google Cloud, DigitalOcean, Render, Railway, Vultr or your own server: pick the tables and refresh them every hour or every day.
          </p>
        </div>
        <ul className="s-logos__grid" data-animate>
          {LOGOS.map((l) => (
            <li key={l.name}>
              <svg viewBox="0 0 24 24" aria-hidden>
                <path d={l.path} fill={l.darkColor ?? l.color ?? "currentColor"} />
              </svg>
              {l.name}
            </li>
          ))}
        </ul>
        <p className="s-logos__note">
          Excel and CSV uploads work too. Hosts are examples of where your database can run, not partners.{" "}
          <Link href="/support-center#contact" className="s-link s-nowrap">
            Talk to us about partnering
          </Link>
        </p>

      </div>
    </section>
  );
}
