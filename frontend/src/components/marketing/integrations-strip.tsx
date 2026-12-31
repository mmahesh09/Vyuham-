import Link from "next/link";

import { INTEGRATIONS } from "@/components/marketing/integrations";
import { StatusBadge } from "@/components/ui/status-badge";
import { ConnectorLogo } from "@/features/connectors/connector-logo";

import "./integrations-strip.css";

/** The homepage's last section: only the databases people can connect today, and the way to the full list. */
export function IntegrationsStrip() {
  return (
    <section aria-labelledby="strip-title" className="d-strip">
      <div className="d-in">
        <div className="d-strip__head">
          <h2 id="strip-title">Reads the databases you already run</h2>
          <Link href="/integrations" className="s-link">
            All integrations
          </Link>
        </div>
        <ul>
          {INTEGRATIONS.map((c) => (
            <li key={c.slug}>
              <Link href={`/integrations/${c.slug}`} prefetch={false}>
                <ConnectorLogo id={c.slug} name={c.name} />
                <span>
                  {c.name}
                  {c.status === "beta" && <StatusBadge status="beta" className="ml-2" />}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
