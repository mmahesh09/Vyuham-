import { Plus } from "lucide-react";
import Link from "next/link";

import { IsoFigure } from "@/components/marketing/iso/iso-figure";
import type { FigureName } from "@/components/marketing/iso/figures.generated";
import { JsonLd, breadcrumbs, faqPage } from "@/components/marketing/json-ld";
import { Shot } from "@/components/marketing/product-story";
import { Reveal } from "@/components/marketing/reveal";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { SITE_URL } from "@/lib/site";

export type ProductPageContent = {
  path: string;
  /** The product's own name and who it is for, e.g. "Kaveri, for engineering teams". */
  name: string;
  breadcrumb: string;
  headline: string;
  lead: string;
  shot: { src: string; width: number; height: number; alt: string; caption: string };
  figure: { name: FigureName; title: string; text: string; heading: string };
  featuresTitle: string;
  features: [string, string][];
  limits: string[];
  faq: { q: string; a: string }[];
  /** The other product, for the closing link. */
  other: { href: string; text: string };
  close: string;
};

/** A product page: hero, the real capture, how it works, the features, what it doesn't do yet, and questions. */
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
              featureList: c.features.map(([title]) => title),
              offers: { "@type": "Offer", price: "0", priceCurrency: "INR", description: "Free during the beta" },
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
            <p className="s-caption">{c.name}</p>
            <h1 id="p-title" className="s-h1 s-h1--s">
              {c.headline}
            </h1>
            <div className="s-grid">
              <p className="s-lead col-span-12 lg:col-span-6">{c.lead}</p>
              <div className="col-span-12 lg:col-start-8 lg:col-span-5 s-stack-md">
                <div className="s-actions">
                  <TrackedLink place={`product:${c.path}`} href="/signup" className="s-btn s-btn--primary">
                    Start for free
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
          <div className="s-container s-split s-split--wide">
            <div className="s-split__text s-stack-lg" data-animate>
              <h2 id="how-title" className="s-h2">
                {c.figure.heading}
              </h2>
              <p className="s-body">{c.figure.text}</p>
            </div>
            <div className="s-split__media" data-animate>
              <IsoFigure name={c.figure.name} fig="Fig 1" title={c.figure.title} />
            </div>
          </div>
        </section>

        <section aria-labelledby="features-title" className="s-section s-rule">
          <div className="s-container">
            <h2 id="features-title" className="s-h2 s-gap-head">
              {c.featuresTitle}
            </h2>
            <dl className="s-rows">
              {c.features.map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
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

        <section aria-label="More" className="s-section--s s-rule">
          <div className="s-container">
            <p className="s-lead">
              <Link href={c.other.href} className="s-link">
                {c.other.text}
              </Link>
              , or see{" "}
              <Link href="/integrations" className="s-link">
                the databases it connects to
              </Link>
              .
            </p>
          </div>
        </section>
      </main>
      <SiteFooter close={<FooterCta place={`product:${c.path}`} title={c.close} />} />
    </div>
  );
}
