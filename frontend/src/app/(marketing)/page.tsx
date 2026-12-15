import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LINKEDIN_URL, RSS_ALTERNATE, SITE_URL } from "@/lib/site";
import { DataFlowSection } from "@/components/marketing/data-flow";
import { DatabaseSection } from "@/components/marketing/database-section";
import { Hero } from "@/components/marketing/hero";
import { IntelligenceSection } from "@/components/marketing/intelligence-section";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { Reveal } from "@/components/marketing/reveal";
import { Key, SectionHead } from "@/components/marketing/section-head";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { PricingSection } from "@/components/ui/pricing-section";
import { StatsBand } from "@/components/ui/stats-band";
import { PLAN_CONFIG } from "@/features/billing/plans";
import { PAID_NOTE, PRICE_FOOTNOTE, PRICING_PLANS } from "@/features/billing/pricing-plans";

const SITE_NAME = "Vyuham";
/** The plans shown on the homepage; /pricing shows all of them. */
const FEATURED_PLANS = ["free", "starter", "pro"];
const DESCRIPTION =
  "Vyuham is an AI data intelligence platform. Connect PostgreSQL, MySQL, SQL Server or Redshift and ask in plain English: answers are checked against your tables, with forecasts, unusual-value flags and a Why panel, plus pipelines and masking underneath. Free in beta.";

export const metadata: Metadata = {
  title: "AI Data Intelligence Platform",
  description: DESCRIPTION,
  alternates: { canonical: "/", types: RSS_ALTERNATE },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: "Vyuham: the AI data intelligence platform for your own data",
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "Vyuham: the AI data intelligence platform for your own data",
    description: DESCRIPTION,
  },
};

/** What the product does, for the structured data. The page tells the same story in chapters. */
const FEATURES = [
  "Ask questions in plain English, checked against your data",
  "Dashboards with forecasts, unusual-point flags and a Why panel",
  "AI Data Engineer that drafts pipelines for your approval",
  "AI SQL help: write, explain, fix and optimize queries",
  "Pipelines with merge destinations and run-after triggers",
  "CSV, Excel, JSON and Parquet uploads, and Google Sheets import",
  "SQL Workbench and dynamic tables",
  "Metrics catalog with versions, tests and approval",
  "Dataset versions and lineage",
  "Data quality checks, including an Unusual change rule",
  "Access rules and masking",
];

/** `text` is the plain-text answer used for the FAQPage structured data. */
const FAQ: { q: string; a: React.ReactNode; text: string }[] = [
  {
    q: "How much does it cost?",
    text: "Free during the beta, with no card needed. Paid plans will start at ₹999 a month.",
    a: (
      <>
        Free during the beta, with no card needed. Paid plans will start at ₹999 a month.{" "}
        <Link href="/pricing" className="s-link s-nowrap">
          See pricing
        </Link>
      </>
    ),
  },
  {
    q: "Which databases can I connect?",
    text: "PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift, read-only. PostgreSQL connections can use CA and client certificates. You can also upload CSV, Excel, JSON and Parquet files, including a zipped folder of partitioned Parquet.",
    a: (
      <>
        PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift, read-only. PostgreSQL connections can use CA and
        client certificates. You can also upload CSV, Excel, JSON and Parquet files, including a zipped folder of
        partitioned Parquet.
      </>
    ),
  },
  {
    q: "Is my data safe?",
    text: "Connections are read-only. Sensitive columns are found for you and masked by role in every query, dashboard, export and share link. An organization can require two-factor sign-in for owners and admins, and everyone can see their recent sign-ins on their profile.",
    a: (
      <>
        Connections are read-only. Sensitive columns are found for you and masked by role in every query, dashboard,
        export and share link. An organization can require two-factor sign-in for owners and admins, and everyone can see their recent
        sign-ins on their profile.
      </>
    ),
  },
  {
    q: "What does the AI see?",
    text: "When you ask a question, Claude sees the datasets and columns you can access, with a few example values from columns that aren't masked. Hidden columns are left out, and masked columns never send values. Claude returns a short plan, not SQL, and Vyuham checks every column, filter and date in it before running the query.",
    a: (
      <>
        When you ask a question, Claude sees the datasets and columns you can access, with a few example values from
        columns that aren&apos;t masked. Hidden columns are left out, and masked columns never send values. Claude
        returns a short plan, not SQL, and Vyuham checks every column, filter and date in it before running the query.
      </>
    ),
  },
];

/** Structured data: the product and the FAQ, built from the same content as the page. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/icon.svg`,
      sameAs: [LINKEDIN_URL],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: SITE_NAME,
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: SITE_NAME,
      url: SITE_URL,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description: DESCRIPTION,
      featureList: FEATURES,
      publisher: { "@id": `${SITE_URL}/#organization` },
      offers: { "@type": "Offer", price: "0", priceCurrency: "INR", description: "Free during the beta" },
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map(({ q, text }) => ({
        "@type": "Question",
        name: q,
        acceptedAnswer: { "@type": "Answer", text },
      })),
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        // Escape "<" so the JSON can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <main>
        <Reveal />
        {/* 1. Hero */}
        <Hero />

        <IntelligenceSection />

        <DatabaseSection />

        <DataFlowSection />

        <HowItWorks />

        <section id="numbers" aria-labelledby="numbers-title" className="s-section s-rule s-anchor">
          <div className="s-container">
            <SectionHead id="numbers-title" label="At a glance">
              What you get on <Key>day one</Key>
            </SectionHead>
            <StatsBand layout="divided" />
          </div>
        </section>

        <section id="pricing" aria-label="Pricing" className="s-anchor">
          <PricingSection
            as="h2"
            align="start"
            title={
              <>
                Free during <Key>the beta.</Key>
              </>
            }
            subtitle="Start on Free with no card. Keep everything you build."
            plans={PRICING_PLANS.filter((p) => FEATURED_PLANS.includes(p.id))}
            maxHighlights={4}
            annualDiscountPercent={PLAN_CONFIG.annual_discount_percent}
            paidNote={PAID_NOTE}
            after={
              <div className="s-legal s-legal--boxed">
                <p className="text-[16px] text-text">Business and Enterprise for larger teams</p>
                <TrackedLink place="pricing:compare" href="/pricing" className="s-link text-[15px]">
                  Compare every plan
                </TrackedLink>
              </div>
            }
            footnote={PRICE_FOOTNOTE}
          />
        </section>

        <section id="faq" aria-labelledby="faq-title" className="s-section s-rule s-anchor">
          <div className="s-container s-grid">
            <h2 id="faq-title" className="s-h2 col-span-12 lg:col-span-4">
              Questions
            </h2>
            <div className="s-faq col-span-12 lg:col-span-8">
              {FAQ.map(({ q, a }) => (
                <details key={q}>
                  <summary>
                    {q}
                    <Plus aria-hidden />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 8. Footer */}
      {/* The close: the idea behind the name (vyuha, a formation), and one action. */}
      <SiteFooter
        close={<FooterCta id="final-cta" place="closing" title={
              <>
                Your data, lined up around <Key>the answer that matters.</Key>
              </>
            }
          />
        }
      />
    </>
  );
}
