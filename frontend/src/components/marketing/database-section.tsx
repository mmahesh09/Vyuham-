import Link from "next/link";

import { GridBackground } from "@/components/marketing/grid-background";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { SectionHead } from "@/components/marketing/section-head";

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
    <section id="databases" aria-labelledby="databases-title" className="s-section s-rule s-anchor s-gridded">
      <GridBackground cells="open" />
      <div className="s-container">
        <SectionHead id="databases-title" label="Bring your own data">
          Connect the databases you already run.
        </SectionHead>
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
          Upload CSV, Excel, JSON or Parquet files too. Hosts shown are examples, not partners.{" "}
          <Link href="/support-center#contact" className="s-link s-nowrap">
            Talk to us about partnering
          </Link>
        </p>

      </div>
    </section>
  );
}
