import { Database } from "lucide-react";

import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";

// Tailark's veil logo cloud, showing what Vyuham reads from: five engines, then hosts that run them.
const NAMES = ["PostgreSQL", "MySQL", "MariaDB", "SQL Server", "Amazon Redshift", "Supabase", "Neon", "DigitalOcean"];

export default function LogoCloud() {
  return (
    <section aria-labelledby="logos-title" className="d-logos">
      <h2 id="logos-title">Reads directly from the databases you run</h2>
      <ul>
        {NAMES.map((name) => {
          const logo = DATABASE_LOGOS.find((l) => l.name === name);
          return (
            <li key={name}>
              {logo ? (
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d={logo.path} />
                </svg>
              ) : (
                <Database strokeWidth={1.75} aria-hidden />
              )}
              {name}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
