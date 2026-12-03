import { Check, Plus, X } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { LINKEDIN_URL, RSS_ALTERNATE, SITE_URL } from "@/lib/site";
import { Hero } from "@/components/marketing/hero";
import { FeatureTour, type TourStep } from "@/components/marketing/feature-tour";
import { LazyLiveDashboard, LazyStoryFeed } from "@/components/marketing/lazy-demos";
import { QualityShot } from "@/components/marketing/quality-shot";
import { RegionsMap } from "@/components/marketing/regions-map";
import { DATABASE_LOGOS } from "@/components/marketing/integration-grid";
import { GovernanceShot, PipelineShot, WorkbenchShot } from "@/components/marketing/platform-shots";
import { Reveal } from "@/components/marketing/reveal";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { body, container, delay, h2, sectionY } from "@/components/marketing/tokens";
import { SolutionFlow } from "@/components/marketing/solution-flow";
import { Chapter } from "@/components/marketing/chapter";
import { ClosingCta, PrimaryCta, SecondaryCta } from "@/components/marketing/cta";
import { PricingSection } from "@/components/ui/pricing-section";
import { PLAN_CONFIG } from "@/features/billing/plans";
import { PAID_NOTE, PRICE_FOOTNOTE, PRICING_PLANS } from "@/features/billing/pricing-plans";

const SITE_NAME = "Vyuham";
const DESCRIPTION =
  "Vyuham is an analytics and data engineering platform. Ask your data in plain English, build pipelines in SQL and mask sensitive columns. Free in beta.";

export const metadata: Metadata = {
  title: "Analytics and Data Engineering Platform",
  description: DESCRIPTION,
  alternates: { canonical: "/", types: RSS_ALTERNATE },
  openGraph: {
    type: "website",
    url: "/",
    siteName: SITE_NAME,
    title: "Vyuham: analytics and data engineering on one copy of your data",
    description: DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "Vyuham: analytics and data engineering on one copy of your data",
    description: DESCRIPTION,
  },
};


/** Section label: small mono caps, no numbering. */
function Eyebrow({ children, className = "" }: { children: string; className?: string }) {
  return <Chapter className={className}>{children}</Chapter>;
}

/** Section heading on the 12-column grid: label and headline left, one supporting paragraph right. */
function SectionHead({ eyebrow, title, children }: { eyebrow: string; title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div data-animate className="mb-14 grid gap-6 border-t border-line pt-8 lg:grid-cols-12 lg:items-end">
      <div className="flex flex-col gap-6 lg:col-span-7">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h2 className={h2}>{title}</h2>
      </div>
      {children && <p className={`${body} max-w-[46ch] lg:col-span-4 lg:col-start-9`}>{children}</p>}
    </div>
  );
}

/** Engines and hosts Vyuham connects to, drifting sideways. Logos are claims: see the note under #databases. */
function LogoMarquee() {
  const row = (dup: boolean) =>
    DATABASE_LOGOS.map((l) => (
      <li key={`${l.name}-${dup}`} className={`flex shrink-0 items-center gap-2.5 px-8 text-faint transition-colors duration-200 hover:text-muted ${dup ? "marquee-dup" : ""}`} aria-hidden={dup || undefined}>
        <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
          <path d={l.path} fill="currentColor" />
        </svg>
        <span className="text-[15px] font-medium">{l.name}</span>
      </li>
    ));
  return (
    <div className="marquee overflow-hidden">
      <ul className="marquee-track py-2" aria-label="Databases and hosts Vyuham connects to">
        {row(false)}
        {row(true)}
      </ul>
    </div>
  );
}


/** The feature tour: six outcomes, each with the product figure that shows it. Figures use sample data. */
const TOUR: TourStep[] = [
  {
    id: "analytics",
    label: "Ask",
    group: "Ask",
    title: "Ask questions in plain English",
    text: "Type “Revenue by month”. You get a one-line answer and the chart, worked out by a real query on your data.",
    points: ["Totals, rankings, trends and breakdowns", "Shows how every answer was worked out", "Pin the chart to a dashboard"],
    caption: "A live dashboard, with sample data",
    visual: <LazyLiveDashboard />,
  },
  {
    id: "dashboards",
    label: "Dashboards",
    group: "Ask",
    title: "Dashboards",
    text: "Every chart opens with a sentence saying what changed. One date filter moves them all, and the board update goes out as a link.",
    points: ["Variables, annotations and auto-refresh", "Alerts and scheduled PDF or CSV reports", "Read-only share links you can switch off"],
    caption: "Headlines above every chart",
    visual: <LazyStoryFeed />,
  },
  {
    id: "pipelines",
    label: "Pipelines",
    group: "Build",
    title: "Pipelines",
    text: "Build the clean-up as steps on a canvas, or describe it and let the AI Data Engineer draft it from your real tables. Nothing it writes runs until a person approves it.",
    points: ["Bronze, Silver and Gold layers", "Backfills, versions and cancellation", "A readable log for every step"],
    caption: "A pipeline run, step by step",
    visual: <PipelineShot />,
  },
  {
    id: "workbench",
    label: "SQL",
    group: "Build",
    title: "SQL Workbench and dynamic tables",
    text: "Write the query in the SQL Workbench, then save it as a dynamic table. It refreshes on schedule, upstream tables first.",
    points: ["Autocomplete, query plans and a performance advisor", "Parameters and a private history", "Export results to Excel"],
    caption: "The SQL Workbench and dynamic tables",
    visual: <WorkbenchShot />,
  },
  {
    id: "quality",
    label: "Quality",
    group: "Build",
    title: "Data quality checks",
    text: "Put rules on every table and watch its quality score. When a check fails, a gate stops the pipeline before the rows reach a dashboard.",
    points: ["A rule wizard for common checks", "Quality scores and drift detection", "Lineage for every table"],
    caption: "Data quality on orders_clean, with sample data",
    visual: <QualityShot />,
  },
  {
    id: "governance",
    label: "Masking",
    group: "Govern",
    title: "Access rules and masking",
    text: "Find columns with emails, phone numbers or IDs and mask them per role. The rule holds in queries, exports, share links and AI requests.",
    points: ["Sensitive-data scanning", "Masking and column access", "An audit log and workload cost reports"],
    caption: "Governance: scanning, masking and the audit log",
    visual: <GovernanceShot />,
  },
];

const DATA_FACTS = [
  { label: "Read-only sessions", text: "Every database connection is opened read-only, and queries have a time limit." },
  { label: "Encrypted password", text: "Your database password is stored encrypted and never shown again." },
  { label: "Your choice of tables", text: "Only the tables you pick are copied into your workspace." },
  { label: "Messy files are fine", text: "One header row and one record per row. Correct a column type once and later charts use the fix." },
];

const COMPARE = [
  { topic: "Where the work lives", them: "A BI tool, a pipeline tool and scripts", us: "One workspace for both" },
  { topic: "Copies of the data", them: "One per tool, drifting apart", us: "One copy, every tool reads it" },
  { topic: "Access rules", them: "Set again in each tool", us: "Set once, enforced on every query" },
  { topic: "Getting a number", them: "Ask whoever built the report", us: "Type the question" },
  { topic: "When a job fails", them: "A cron log someone checks later", us: "The failed step, its log and a retry button" },
  { topic: "Pricing", them: "A separate licence for each tool", us: "One subscription for analytics and pipelines" },
];

/** `text` is the plain-text answer used for the FAQPage structured data. */
const FAQ: { q: string; a: React.ReactNode; text: string }[] = [
  {
    q: "Who is Vyuham for?",
    text: "Teams where some people need answers and someone prepares the data, or one person does both. Business users ask questions and read dashboards. Analysts and engineers build pipelines, SQL and dynamic tables on the same data.",
    a: (
      <>
        Teams where some people need answers and someone prepares the data, or one person does both. Business users ask
        questions and read dashboards. Analysts and engineers build pipelines, SQL and dynamic tables on the
        same data.
      </>
    ),
  },
  {
    q: "How much does it cost?",
    text: "It’s free during the beta. When paid plans open there will be a Free plan and paid plans from ₹999 a month. Each plan includes a set number of users, storage, AI credits and pipeline runs. The pricing page lists them all. No credit card is needed to sign up.",
    a: (
      <>
        It’s free during the beta. When paid plans open there will be a Free plan and paid plans from ₹999 a month. Each
        plan includes a set number of users, storage, AI credits and pipeline runs.{" "}
        <Link href="/pricing" className="underline underline-offset-4">
          See pricing
        </Link>
        . No credit card is needed to sign up.
      </>
    ),
  },
  {
    q: "Which databases can I connect?",
    text: "PostgreSQL and MySQL, including MariaDB through the MySQL option. Hosted databases work when they accept connections from the internet. Pick the tables you want and refresh them every hour or every day.",
    a: (
      <>
        PostgreSQL and MySQL, including MariaDB through the MySQL option. Hosted databases work when they
        accept connections from the internet. Pick the tables you want and refresh them every hour or every day.
      </>
    ),
  },
  {
    q: "Does Vyuham use AI?",
    text: "In two places, when AI is switched on: SQL help in the SQL Workbench and the AI Data Engineer for pipelines. The AI sees table and column names, never masked or sensitive values. Its SQL is checked against your tables first, and nothing it writes runs until a person approves it. Plain-English questions on dashboards use rules and a real query, so every number comes from your data.",
    a: (
      <>
        In two places, when AI is switched on: SQL help in the SQL Workbench and the AI Data Engineer for pipelines. The
        AI sees table and column names, never masked or sensitive values, and nothing it writes runs until a
        person approves it. Plain-English questions on dashboards use rules and a real query, so every number
        comes from your data.
      </>
    ),
  },
  {
    q: "How is sensitive data protected?",
    text: "A scanner flags columns with emails, phone numbers, names, addresses, financial details or government IDs. Masking policies and column access then apply inside the query engine, so queries, previews, exports, dashboards, shared links and AI requests all see the masked value. Owners always see full values, and every change is in the audit log.",
    a: (
      <>
        A scanner flags columns with emails, phone numbers, names, addresses, financial details or government IDs.
        Masking and column access then apply inside the query engine, so queries, exports, dashboards,
        shared links and AI requests all see the masked value. Every change is in the audit log.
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
      featureList: TOUR.map((step) => step.title),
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
      <Reveal />
      <SiteNav />

      <main className="overflow-x-clip">
        <Hero />

        {/* Database logos, under the hero */}
        <section aria-label="At a glance" className="pb-[clamp(56px,8vw,96px)]">
          <div className={container}>
            <p className="mb-6 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">
              Connects to PostgreSQL and MySQL, wherever they’re hosted
            </p>
            <LogoMarquee />
          </div>
        </section>

        {/* The solution */}
        <section id="solution" className={`band scroll-mt-16 ${sectionY}`}>
          <div className={container}>
            <SectionHead eyebrow="The solution" title="Connect a source, clean it, then ask it questions.">
              Kaveri cleans your data into Bronze, Silver and Gold tables. Vyuham answers questions from the Gold tables.
              One set of access rules covers both.
            </SectionHead>
            <SolutionFlow />
            <div className="mt-14 flex flex-col items-start gap-4">
              <div className="flex flex-wrap gap-3">
                <PrimaryCta />
                <SecondaryCta />
              </div>
              <p className="text-[14px] text-faint">The sample shows the asking side, with no sign-up. Building starts with a free account.</p>
            </div>
          </div>
        </section>

        {/* The product, one feature at a time */}
        <section id="product" className={`scroll-mt-16 ${sectionY}`}>
          <div className={container}>
            <SectionHead eyebrow="The product" title="What you can do in Vyuham.">
              Vyuham is where you ask and read. Kaveri is where you build. What a pipeline writes, a dashboard reads, and
              what a policy masks stays masked in both.
            </SectionHead>
            <FeatureTour steps={TOUR} />
          </div>
        </section>

        {/* Your data, wherever it runs */}
        <section id="databases" className={`scroll-mt-16 ${sectionY}`}>
          <div className={`${container} grid gap-12 lg:grid-cols-12 lg:gap-x-12`}>
            <div data-animate className="flex flex-col gap-6 border-t border-line pt-8 lg:col-span-5">
              <Eyebrow>Your data</Eyebrow>
              <h2 className={h2}>
                Works with the files and databases you already use.
              </h2>
              <p className={`${body} max-w-[44ch]`}>
                Upload Excel or CSV, or connect PostgreSQL or MySQL in any region that accepts connections from the internet.
                Choose the tables, and Vyuham keeps them fresh. It only ever reads them.
              </p>
              <dl className="mt-2 border-t border-line">
                {DATA_FACTS.map((f) => (
                  <div key={f.label} className="grid gap-1 border-b border-line py-4 sm:grid-cols-[160px_1fr] sm:gap-6">
                    <dt className="text-[15px] font-semibold text-white">{f.label}</dt>
                    <dd className="text-[15px] leading-relaxed text-muted">{f.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div data-animate style={delay(120)} className="lg:col-span-7 lg:self-center">
              <RegionsMap />
              <p className="mt-6 max-w-[62ch] text-[13px] leading-relaxed text-faint">
                MariaDB connects through the MySQL option. Supabase, Neon and the other hosts in the strip above are examples of
                where these databases run, not partners or endorsements.
              </p>
            </div>
          </div>
        </section>

        {/* Compared */}
        <section id="compare" className={`band scroll-mt-4 ${sectionY}`}>
          <div className={container}>
            <SectionHead eyebrow="Compared" title="Vyuham compared with a separate BI tool and pipeline tool.">
              Power BI and Airflow go deeper on their own. Vyuham suits teams that want both on one copy of the data.
            </SectionHead>
            <p className="mb-3 text-[13px] text-white/45 md:hidden">Swipe the table sideways to compare →</p>
            <div data-animate className="-mx-[clamp(16px,5vw,48px)] overflow-x-auto px-[clamp(16px,5vw,48px)]">
              <table className="w-full min-w-[640px] border-collapse text-left">
                <caption className="sr-only">{SITE_NAME} compared with a separate BI tool, pipeline tool and scripts</caption>
                <thead>
                  <tr className="border-b border-white/20">
                    <th scope="col" className="w-[26%] py-4 pr-6 text-sm font-normal text-white/45"><span className="sr-only">Topic</span></th>
                    <th scope="col" className="py-4 pr-6 text-sm font-normal text-white/45">BI tool + pipeline tool + scripts</th>
                    <th scope="col" className="bg-white/[0.03] px-6 py-4 text-sm font-medium text-primary">{SITE_NAME}</th>
                  </tr>
                </thead>
                <tbody>
                  {COMPARE.map((row) => (
                    <tr key={row.topic} className="border-b border-white/10">
                      <th scope="row" className="py-6 pr-6 text-base font-medium text-white">{row.topic}</th>
                      <td className="py-6 pr-6 text-base font-normal text-white/45">
                        <span className="inline-flex items-center gap-2.5"><X className="size-4 shrink-0" aria-hidden />{row.them}</span>
                      </td>
                      <td className="bg-white/[0.03] px-6 py-6 text-[17px] font-medium text-white">
                        <span className="inline-flex items-center gap-2.5"><Check className="size-4 shrink-0 text-muted" strokeWidth={1.5} aria-hidden />{row.us}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-16">
          <div className={container}>
            <div className="border-t border-line" />
          </div>
          <PricingSection
            as="h2"
            align="start"
            eyebrow={<Eyebrow>Pricing</Eyebrow>}
            title="Free during the beta."
            subtitle="Every plan includes analytics and pipelines. Start on Free with no card, and keep what you build when paid plans open."
            plans={PRICING_PLANS}
            annualDiscountPercent={PLAN_CONFIG.annual_discount_percent}
            paidNote={PAID_NOTE}
            footnote={
              <>
                {PRICE_FOOTNOTE}{" "}
                <Link href="/pricing" className="text-muted underline underline-offset-4 hover:text-text">
                  Compare every plan
                </Link>
              </>
            }
          />
        </section>

        {/* FAQ */}
        <section id="faq" className={`band scroll-mt-4 ${sectionY}`}>
          <div className={`${container} grid gap-12 lg:grid-cols-[4fr_7fr]`}>
            <h2 data-animate className={h2}>
              <Eyebrow className="mb-6 flex">FAQ</Eyebrow>
              Questions
            </h2>
            <div data-animate className="border-t border-white/20">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="group border-b border-white/10">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-6 text-[17px] font-medium text-white [&::-webkit-details-marker]:hidden">
                    {q}
                    <Plus className="size-4 shrink-0 text-faint transition-transform duration-200 group-open:rotate-45" strokeWidth={1.5} aria-hidden />
                  </summary>
                  <p className="max-w-[60ch] pb-7 text-base font-normal leading-relaxed text-white/70">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <ClosingCta id="final-cta" />
      </main>

      <SiteFooter showCta={false} />
    </>
  );
}

