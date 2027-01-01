import type { Metadata } from "next";

import { DeveloperNav } from "@/components/marketing/developer-nav";
import { JsonLd, breadcrumbs, webPage } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { RELEASES } from "@/content/releases";
import { openGraph } from "@/lib/site";

const TITLE = "Changelog: what changed in each Vyuham release";
const DESCRIPTION = "Release notes for Vyuham, newest first: data engineering, analytics, governance and AI.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/changelog" },
  openGraph: openGraph("/changelog", TITLE, DESCRIPTION),
};

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The same notes as the app's What's new page (src/content/releases.ts). */
export default function ChangelogPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/changelog", "Changelog", DESCRIPTION), breadcrumbs([["Home", "/"], ["Changelog", "/changelog"]])] }} />
      <SiteHeader />
      <DeveloperNav current="/changelog" />
      <main className="flex-1">
        <section className="s-hero">
          <div className="s-container">
            <h1 className="s-h1 s-h1--s">Changelog</h1>
          </div>
        </section>
        {RELEASES.map((r) => (
          <section key={r.version} aria-labelledby={`v${r.version}`} className="s-section s-rule">
            <div className="s-container s-grid">
              <div className="col-span-12 lg:col-span-4 s-stack-md">
                <h2 id={`v${r.version}`} className="s-h2">
                  {r.version}
                </h2>
                <p className="s-body">
                  <time dateTime={r.date}>{DATE.format(new Date(r.date))}</time>
                </p>
              </div>
              <div className="s-prose col-span-12 lg:col-start-6 lg:col-span-7">
                <p className="s-lead">
                  <b>{r.title}.</b> {r.summary}
                </p>
                {r.sections.map((s) => (
                  <div key={s.title}>
                    <h3>{s.title}</h3>
                    {s.body.map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
