import type { Metadata } from "next";
import Link from "next/link";

import { GlossaryIndex } from "@/components/marketing/glossary-index";
import { breadcrumbs, JsonLd } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { TERMS } from "@/content/glossary";
import { openGraph, SITE_URL } from "@/lib/site";

import "@/components/marketing/light-home.css";
import "./glossary.css";

const TITLE = "Data glossary: engineering, analytics and machine learning";
const DESCRIPTION = `${TERMS.length} data engineering, data analytics and machine learning terms explained in plain words, from A/B test to zero-shot learning.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/glossary" },
  openGraph: openGraph("/glossary", TITLE, DESCRIPTION),
};

const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "DefinedTermSet",
      "@id": `${SITE_URL}/glossary`,
      name: "Data glossary",
      description: DESCRIPTION,
      hasDefinedTerm: TERMS.map(({ id, name, aka, text }) => ({
        "@type": "DefinedTerm",
        name,
        alternateName: aka,
        description: text,
        url: `${SITE_URL}/glossary#${id}`,
      })),
    },
    breadcrumbs([["Home", "/"], ["Glossary", "/glossary"]]),
  ],
};

export default function GlossaryPage() {
  return (
    <div className="d-home g-page">
      <JsonLd data={JSON_LD} />
      <a href="#content" className="d-skip">
        Skip to content
      </a>
      <SiteNav />
      <main id="content">
        <div className="d-in g-head">
          <h1 className="d-h1">The language of data, in plain words</h1>
          <p className="d-lead">
            {TERMS.length} terms from data engineering, data analytics and machine learning. Each one says what it means
            and which others to read next.
          </p>
        </div>
        <GlossaryIndex />
        <p className="d-in g-missing">
          Is a term missing or unclear?{" "}
          <Link href="/support-center#contact" className="s-link">
            Tell us
          </Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
