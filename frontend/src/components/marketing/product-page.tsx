import { Plus } from "lucide-react";
import Link from "next/link";

import { JsonLd, breadcrumbs, faqPage } from "@/components/marketing/json-ld";
import { Shot } from "@/components/marketing/product-story";
import { Reveal } from "@/components/marketing/reveal";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { StatusBadge } from "@/components/ui/status-badge";
import { FEATURES, type FeatureId } from "@/content/features";
import { AREAS } from "@/content/platform";
import { SITE_URL } from "@/lib/site";

export type ProductPageContent = {
  path: string;
  /** The area and who it is for, e.g. "Data Engineering, for engineering teams". */
  name: string;
  breadcrumb: string;
  headline: string;
  lead: string;
  shot: { src: string; width: number; height: number; alt: string; caption: string };
  figure: { text: string; heading: string };
  featuresTitle: string;
  /** A third entry marks one that isn't available yet. */
  features: [title: string, text: string, feature?: FeatureId][];
  limits: string[];
  /** Shown under "On the roadmap" with its status, so it never reads as available. */
  roadmap: FeatureId[];
  faq: { q: string; a: string }[];
  close: string;
};

/** An area page: hero, the real capture, how it works, the features, what it doesn't do yet, the roadmap, and questions. */
export function ProductPage({ c, description }: { c: ProductPageContent; description: string }) {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            breadcrumbs([
              ["Home", "/"],
              [c.breadcrumb, c.path],
            ]),
            {
              "@type": "SoftwareApplication",
              name: `Vyuham: ${c.breadcrumb}`,
              url: `${SITE_URL}${c.path}`,
              applicationCategory: "BusinessApplication",
              operatingSystem: "Web",
              description,
              featureList: c.features.filter(([, , later]) => !later).map(([title]) => title),
              offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free during the beta" },
            },
            faqPage(c.faq),
          ],
        }}
      />
      <SiteHeader />
      <main className="flex-1">
        <Reveal />
        <section aria-labelledby="p-title" className="s-hero">
          <div className="s-container s-stack-xl">
            <p className="s-caption flex flex-wrap items-center gap-3">
              {c.name} <StatusBadge status="available" />
            </p>
            <h1 id="p-title" className="s-h1 s-h1--s">
              {c.headline}
            </h1>
            <div className="s-grid">
              <p className="s-lead col-span-12 lg:col-span-6">{c.lead}</p>
              <div className="col-span-12 lg:col-start-8 lg:col-span-5 s-stack-md">
                <div className="s-actions">
                  <TrackedLink place={`product:${c.path}`} href="/signup" className="s-btn s-btn--primary">
                    Get started free
                  </TrackedLink>
                  <TrackedLink place={`product:${c.path}`} href="/try" className="s-btn s-btn--ghost">
                    Try the sample data
                  </TrackedLink>
                </div>
                <p className="s-terms">Free during the beta. No card needed.</p>
              </div>
            </div>
          </div>
        </section>

        <section aria-label="The product" className="s-section--s">
          <div className="s-container">
            <Shot {...c.shot} sizes="(min-width: 1440px) 1312px, 100vw" />
          </div>
        </section>

        <section aria-labelledby="how-title" className="s-section s-rule">
          <div className="s-container">
            <div className="s-stack-lg s-measure" data-animate>
              <h2 id="how-title" className="s-h2">
                {c.figure.heading}
              </h2>
              <p className="s-body">{c.figure.text}</p>
            </div>
          </div>
        </section>

        <section aria-labelledby="features-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="features-title" className="s-h2 s-gap-head">
              {c.featuresTitle}
            </h2>
            <dl className="s-rows">
              {c.features.map(([title, text, later]) => (
                <div key={title}>
                  <dt>
                    {title} {later && <StatusBadge feature={later} className="ml-1 align-middle" />}
                  </dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section aria-labelledby="limits-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="limits-title" className="s-h2 col-span-12 lg:col-span-5">
              What it doesn&apos;t do yet
            </h2>
            <ul className="s-list s-list--plain col-span-12 lg:col-start-7 lg:col-span-6">
              {c.limits.map((l) => (
                <li key={l}>
                  <p className="s-body">{l}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {c.roadmap.length > 0 && (
          <section aria-labelledby="roadmap-title" className="s-section s-rule">
            <div className="s-container s-grid">
              <div className="col-span-12 lg:col-span-5 s-stack-md">
                <h2 id="roadmap-title" className="s-h2">
                  On the roadmap
                </h2>
                <p className="s-body">Not available yet. We&apos;ll say so here when each one ships.</p>
              </div>
              <ul className="s-later col-span-12 lg:col-start-7 lg:col-span-6">
                {c.roadmap.map((id) => (
                  <li key={id}>
                    <p>{FEATURES[id].name}</p>
                    <StatusBadge feature={id} />
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}

        <section aria-labelledby="faq-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <h2 id="faq-title" className="s-h2 col-span-12 lg:col-span-4">
              Questions
            </h2>
            <div className="s-faq col-span-12 lg:col-span-8">
              {c.faq.map(({ q, a }) => (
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

        <nav aria-label="The other area of the platform" className="s-section--s s-rule">
          <div className="s-container s-stack-md">
            <p className="s-caption">
              <Link href="/platform" className="s-link">
                The platform
              </Link>
            </p>
            <ul className="s-areas">
              {AREAS.filter((a) => a.href !== c.path).map((a) => (
                <li key={a.slug}>
                  <Link href={a.href} className="s-link">
                    {a.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </nav>
      </main>
      <SiteFooter close={<FooterCta place={`product:${c.path}`} title={c.close} />} />
    </div>
  );
}
