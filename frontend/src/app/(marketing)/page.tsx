import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ANNOUNCEMENT } from "@/content/announcement";
import { getAllPosts } from "@/lib/blog";
import { integrationStatuses } from "@/lib/integration-status";
import { publicGet } from "@/lib/public-api";
import { openGraph, RSS_ALTERNATE, SITE_URL } from "@/lib/site";
import { Announcement } from "@/components/marketing/announcement";
import { GlyphField } from "@/components/marketing/glyph-field";
import { HomeDemo } from "@/components/marketing/home-demo";
import { ORGANIZATION } from "@/components/marketing/json-ld";
import { IntegrationGridSection } from "@/components/marketing/integration-grid-section";
import {
  ClosingSection,
  WhySection,
  FeaturesSection,
  LightHero,
  PrinciplesSection,
  RowsSection,
  UpdatesSection,
} from "@/components/marketing/light-home";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { TrustedCompanies } from "@/components/marketing/trusted-companies";
import type { PublicCompany } from "@/features/showcase/types";

const SITE_NAME = "Vyuham";
const DESCRIPTION =
  "Vyuham is a unified enterprise data and AI platform. Data engineering and analytics in one workspace, on data from your own databases. Free in beta.";

export const metadata: Metadata = {
  title: "Unified Enterprise Data & AI Platform",
  description: DESCRIPTION,
  alternates: { canonical: "/", types: RSS_ALTERNATE },
  openGraph: openGraph("/", "Vyuham: one platform for your data, infrastructure and intelligence", DESCRIPTION),
  twitter: {
    card: "summary_large_image",
    title: "Vyuham: one platform for your data, infrastructure and intelligence",
    description: DESCRIPTION,
  },
};

/** What the product does, for the structured data. The page tells the same story in chapters. */
const FEATURES = [
  "Read-only connections to PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (beta)",
  "Incremental sync and Bronze to Gold pipelines with quality gates",
  "SQL Workbench, dynamic tables, dataset versions and lineage",
  "Plain-English questions, checked against your tables",
  "Dashboards with forecasts and a Why panel, and a metrics catalog",
  "Schedules, run-after triggers, alerts, digests and refresh hooks",
  "Run history and workload reports",
  "Roles, column masking, a sensitive-data scan and an audit log",
];

/** `text` is also the plain-text answer in the FAQPage structured data. */
const FAQ: { q: string; text: string; more?: { href: string; label: string } }[] = [
  {
    q: "What does it cost?",
    text: "Nothing during the beta, and no card is required. Paid plans commence once the beta concludes.",
    more: { href: "/pricing", label: "See pricing" },
  },
  {
    q: "Which databases may I connect?",
    text: "PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (beta), all read-only. PostgreSQL connections can employ CA and client certificates. You may also upload CSV, Excel, JSON and Parquet files, including a zipped folder of partitioned Parquet.",
  },
  {
    q: "What does “your infrastructure” signify today?",
    text: "You connect the databases you already operate, read-only, and Vyuham never writes to them. Vyuham itself runs in our cloud. A release for your own server is coming soon, as are pipelines that run on your own Spark or Trino.",
  },
  {
    q: "Which capabilities exist, and which are forthcoming?",
    text: "Data engineering, analytics, governance, scheduling, alerts and run history are available. Plain-English questions work today by rules. AI help with SQL and pipelines, and machine learning, are coming soon. Retrieval over documents, agents and monitoring of your other compute are planned.",
    more: { href: "/platform", label: "See the platform" },
  },
  {
    q: "Is my data secure?",
    text: "Connections are read-only. Sensitive columns are identified for you and masked by role in every query, dashboard, export and share link. An organisation can mandate two-factor sign-in for owners and admins, and everyone can review their recent sign-ins on their profile.",
  },
  {
    q: "What is the AI permitted to see?",
    text: "Nothing at present: AI is switched off on the hosted service, and questions are read by rules on our own servers. When AI help arrives, Claude, made by Anthropic, will receive your question, the names of the tables and columns you can access, and a few example values from columns not marked sensitive. SQL you ask it to explain is sent as written, and an optional analyst agent would also read rows from its query results.",
    more: { href: "/docs/ai-data-flow", label: "See what each feature sends" },
  },
];

/** Structured data: the product and the FAQ, built from the same content as the page. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    ORGANIZATION,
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
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free during the beta" },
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

export default async function LandingPage() {
  const [posts, statuses, companies] = await Promise.all([
    getAllPosts(),
    integrationStatuses(),
    publicGet<PublicCompany[]>("/showcase/companies", 3600),
  ]);
  const [post] = posts;
  const news = ANNOUNCEMENT ?? (post ? { text: `Read ${post.seoTitle ?? post.title}`, href: `/blog/${post.slug}` } : null);
  return (
    <>
      <script
        type="application/ld+json"
        // Escape "<" so the JSON can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <div className="d-home">
        <a href="#content" className="d-skip">
          Skip to content
        </a>
        {news && <Announcement {...news} />}
        <SiteNav />
        <main id="content">
          <LightHero />
          <TrustedCompanies companies={companies ?? []} />
          <HomeDemo />
          <FeaturesSection />
          <PrinciplesSection />
          <RowsSection />
          <WhySection />
          <section id="faq" aria-labelledby="faq-title" className="d-day">
            <div className="d-in d-faq">
              <div className="d-faq__side">
                <h2 id="faq-title" className="d-h2">
                  Enquiries, resolved
                </h2>
                <GlyphField />
              </div>
              <div className="s-faq">
                {FAQ.map(({ q, text, more }) => (
                  <details key={q}>
                    <summary>
                      {q}
                      <Plus aria-hidden />
                    </summary>
                    <p>
                      {text}{" "}
                      {more && (
                        <Link href={more.href} className="s-link s-nowrap">
                          {more.label}
                        </Link>
                      )}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </section>
          <UpdatesSection posts={posts.slice(0, 3)} />
          <ClosingSection />
          <IntegrationGridSection statuses={statuses} />
        </main>
        <SiteFooter showCta={false} />
      </div>
    </>
  );
}
