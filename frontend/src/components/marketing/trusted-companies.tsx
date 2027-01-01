import { emptyCells } from "@/features/integrations/grid";
import type { PublicCompany } from "@/features/showcase/types";

import { TrustedCompanyLogo } from "./trusted-company-logo";

import "./trusted-companies.css";

/**
 * Companies that use Vyuham and agreed to be shown, between the hero and the demo video. Staff keep the list
 * (/support/admin/companies). With no companies there is no section, so never add an example here.
 */
export function TrustedCompanies({ companies }: { companies: PublicCompany[] }) {
  if (companies.length === 0) return null;
  return (
    <section aria-labelledby="tco-title" className="d-sec tco">
      <h2 id="tco-title" className="d-h2">
        Trusted by Teams Building the Future
      </h2>
      <p className="d-lead">Companies and teams building innovative products with Vyuham.</p>
      <ul>
        {companies.map((c) => (
          <li key={c.id}>
            <a href={c.case_study_url ?? c.website_url} target="_blank" rel="noopener noreferrer" title={c.description ?? undefined}>
              <TrustedCompanyLogo name={c.name} src={`/api/showcase/companies/${c.id}/logo?v=${c.logo_version}`} />
              <span aria-hidden className="tco__name">
                {c.name}
              </span>
              <span className="visually-hidden"> {c.case_study_url ? "case study" : "website"} (opens in a new tab)</span>
            </a>
          </li>
        ))}
        {/* Empty cells finish the last row at each width */}
        {Array.from({ length: 4 }, (_, i) => (
          <li key={i} aria-hidden className="tco__fill" data-at={[5, 3, 2].filter((n) => i < emptyCells(companies.length, n)).join(" ")} />
        ))}
      </ul>
    </section>
  );
}
