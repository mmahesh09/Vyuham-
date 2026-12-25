import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { ANNOUNCEMENT } from "@/content/announcement";
import { getAllPosts } from "@/lib/blog";
import { LINKEDIN_URL, RSS_ALTERNATE, SITE_URL } from "@/lib/site";
import { Actions, BenefitsSection, LightHero, ProductSection, SecuritySection } from "@/components/marketing/light-home";
import { SiteFooter } from "@/components/marketing/site-footer";
import { StepsSection } from "@/components/marketing/steps-section";
import { SiteNav } from "@/components/marketing/site-nav";

const SITE_NAME = "Vyuham";
const DESCRIPTION =
  "Vyuham is a unified enterprise data and AI platform. Data engineering and analytics in one workspace, on data from your own databases. Free in beta.";

export const metadata: Metadata = {
  title: "Unified Enterprise Data & AI Platform",
  description: DESCRIPTION,
  alternates: { canonical: "/", types: RSS_ALTERNATE },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: "Vyuham: one platform for your data, infrastructure and intelligence",
    description: DESCRIPTION,
  },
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
  "AI SQL help and an AI Data Engineer that drafts pipelines for approval",
  "Schedules, run-after triggers, alerts, digests and refresh hooks",
  "Self-hosting with Docker Compose, OpenTelemetry monitoring, run history and workload reports",
  "Roles, column masking, a sensitive-data scan and an audit log",
];

/** `text` is the plain-text answer used for the FAQPage structured data. */
const FAQ: { q: string; a: React.ReactNode; text: string }[] = [
  {
    q: "How much does it cost?",
    text: "Free during the beta, with no card needed. Paid plans start after the beta.",
    a: (
      <>
        Free during the beta, with no card needed. Paid plans start after the beta.{" "}
        <Link href="/pricing" className="s-link s-nowrap">
          See pricing
        </Link>
      </>
    ),
  },
  {
    q: "Which databases can I connect?",
    text: "PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (beta), read-only. PostgreSQL connections can use CA and client certificates. You can also upload CSV, Excel, JSON and Parquet files, including a zipped folder of partitioned Parquet.",
    a: (
      <>
        PostgreSQL, MySQL, MariaDB, SQL Server and Amazon Redshift (beta), read-only. PostgreSQL connections can use CA and
        client certificates. You can also upload CSV, Excel, JSON and Parquet files, including a zipped folder of
        partitioned Parquet.
      </>
    ),
  },
  {
    q: "What does “your infrastructure” mean today?",
    text: "You connect the databases you already run, read-only, and Vyuham never writes to them. You can use Vyuham in our cloud or run the whole platform on your own server with Docker Compose, where AI and outgoing email stay off until an administrator turns them on. Running Vyuham's work on your own Spark, Trino or MLflow is on the roadmap.",
    a: (
      <>
        You connect the databases you already run, read-only, and Vyuham never writes to them. You can use Vyuham
        in our cloud or run the whole platform on your own server with Docker Compose, where AI and outgoing email
        stay off until an administrator turns them on. Running Vyuham&apos;s work on your own Spark, Trino or MLflow
        is on the roadmap.
      </>
    ),
  },
  {
    q: "Which parts are built, and which are planned?",
    text: "Data engineering, analytics and BI, governance and security, and scheduling, alerts and run history are built. AI works today for questions, SQL and pipeline drafts. Machine learning, retrieval over documents, agents and monitoring of your other compute are planned. Each area page lists what is available now and what is on the roadmap.",
    a: (
      <>
        Data engineering, analytics and BI, governance and security, and scheduling, alerts and run history are
        built. AI works today for questions, SQL and pipeline drafts. Machine learning, retrieval over documents, agents and monitoring of your other
        compute are planned. Each area page lists what is available now and what is on the roadmap.{" "}
        <Link href="/platform" className="s-link s-nowrap">
          See the platform
        </Link>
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

export default async function LandingPage() {
  const [post] = await getAllPosts();
  const news = ANNOUNCEMENT ?? (post ? { text: `New on the blog: ${post.seoTitle ?? post.title}`, href: `/blog/${post.slug}` } : null);
  return (
    <>
      <script
        type="application/ld+json"
        // Escape "<" so the JSON can never close the script tag.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD).replace(/</g, "\\u003c") }}
      />
      <div className="d-home">
        <SiteNav />
        <main>
          <LightHero news={news} />
          <ProductSection />
          <BenefitsSection />
          <StepsSection />
          <SecuritySection />
          <section id="faq" aria-labelledby="faq-title" className="d-sec d-faq">
            <h2 id="faq-title" className="d-h2">
              Questions, answered
            </h2>
            <div className="s-faq">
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
            <div id="pricing" className="d-close">
              <div>
                <h2 className="d-h2">Connect one table. Ask it something.</h2>
                <p>Free during the beta. No card needed.</p>
              </div>
              <Actions place="closing" more={{ href: "/pricing", label: "Compare plans" }} />
            </div>
          </section>
        </main>
        <SiteFooter showCta={false} />
      </div>
    </>
  );
}
