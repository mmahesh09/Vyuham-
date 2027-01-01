import { ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { Actions } from "@/components/marketing/light-home";
import { NavFigure } from "@/components/marketing/nav-figure";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { SOLUTIONS, solutionHref } from "@/content/solutions";
import { openGraph } from "@/lib/site";

import "@/components/marketing/light-home.css";
import "./solutions.css";

const TITLE = "Solutions: SaaS, finance, sales and operational analytics";
const DESCRIPTION = "What Vyuham shows SaaS, finance, sales and operations teams, from ready-made dashboards to alerts, on their own data.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/solutions" },
  openGraph: openGraph("/solutions", TITLE, DESCRIPTION),
};

export default function SolutionsPage() {
  return (
    <div className="d-home v-page">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [breadcrumbs([["Home", "/"], ["Solutions", "/solutions"]])] }} />
      <a href="#content" className="d-skip">
        Skip to content
      </a>
      <SiteNav />
      <main id="content">
        <section aria-labelledby="solutions-title" className="d-in v-hero">
          <h1 id="solutions-title" className="d-h1">
            The figures each team answers for
          </h1>
          <div>
            <p className="d-lead">One workspace serves them all, so finance and sales read revenue from the same table, under the same rules.</p>
            <Actions place="solutions" more={{ href: "/try", label: "Try with sample data" }} />
          </div>
        </section>
        {SOLUTIONS.map(({ id, slug, name, summary, listed, shows, questions }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="d-in v-row">
            <NavFigure kind={id} />
            <div>
              <h2 id={`${id}-title`} className="d-h2">
                <Link href={solutionHref({ slug })}>{name}</Link>
              </h2>
              <p className="d-lead">{summary}</p>
              <Link href={solutionHref({ slug })} className="d-btn d-btn--s v-go" aria-label={`See ${name}`}>
                See an example <ArrowRight aria-hidden />
              </Link>
            </div>
            <div>
              <h3>{listed}</h3>
              <ul>
                {shows.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <h3>A question to ask</h3>
              <p>“{questions[0]}”</p>
            </div>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
