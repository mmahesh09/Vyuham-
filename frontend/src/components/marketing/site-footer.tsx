import { ArrowUpRight, Linkedin } from "lucide-react";
import Link from "next/link";

import { LogoMark } from "@/components/layout/logo";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { AREAS } from "@/content/platform";
import { LINKEDIN_URL, SITE_NAME } from "@/lib/site";

type LinkList = [label: string, href: string][];

/** The six areas of the platform, from src/content/platform.ts. */
const PRODUCTS = AREAS.map((a) => ({ name: a.name, line: a.short, href: a.href }));

const COLUMNS: { title: string; links: LinkList }[] = [
  {
    title: "Get started",
    links: [
      ["Platform overview", "/platform"],
      ["Try Vyuham", "/try"],
      ["Pricing", "/pricing"],
      ["Downloads", "/downloads"],
      ["Log in", "/login"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About", "/about"],
      ["Blog", "/blog"],
      ["Documentation", "/docs"],
      ["Integrations", "/integrations"],
    ],
  },
  {
    title: "Support",
    links: [
      ["Support center", "/support-center"],
      ["Help center", "/help"],
      ["System status", "/status"],
    ],
  },
];

const LEGAL: LinkList = [
  ["Privacy", "/privacy"],
  ["Cookies", "/cookies"],
  ["Terms", "/terms"],
];

/**
 * The closing ask: the same next step as everywhere else on the site. `id` lets the homepage keep its
 * #final-cta anchor; `title` lets a page end on its own sentence.
 */
export function FooterCta({
  id,
  title = "Your data, one workspace. Start in minutes.",
  place = "footer",
}: {
  id?: string;
  title?: React.ReactNode;
  place?: string;
}) {
  return (
    <section id={id} aria-labelledby={id ? `${id}-title` : undefined} className="s-close">
      <div className="s-stack-md">
        <h2 id={id ? `${id}-title` : undefined} className="s-statement">
          {title}
        </h2>
        <p className="s-terms">Free during the beta. No card needed.</p>
      </div>
      <div className="s-actions">
        <TrackedLink place={place} href="/signup" className="s-btn s-btn--primary">
          Start for free
        </TrackedLink>
        <TrackedLink place={place} href="/try" className="s-btn s-btn--ghost">
          Try it with sample data
        </TrackedLink>
      </div>
    </section>
  );
}

/**
 * The site footer for every marketing page: the closing ask, the two products as a numbered ledger, the brand and
 * the link columns side by side,
 * the wordmark set large and fading into the page, and the legal row. A page that ends on its own close passes
 * `showCta={false}` and renders <FooterCta> itself.
 */
export function SiteFooter({ showCta = true, close }: { showCta?: boolean; close?: React.ReactNode }) {
  return (
    <footer className="mt-auto">
      <div className="s-container">
        {close ?? (showCta && <FooterCta />)}

        <nav aria-label="Footer" className="s-foot">
          <div className="s-foot__products">
            <h2>Platform</h2>
            <ol>
              {PRODUCTS.map((p, i) => (
                <li key={p.name}>
                  <Link href={p.href} className="s-foot__product">
                    <span className="s-foot__product-num">{String(i + 1).padStart(2, "0")}</span>
                    <span className="s-foot__product-name">{p.name}</span>
                    <span className="s-foot__product-line">{p.line}</span>
                    <ArrowUpRight className="s-foot__product-arrow" strokeWidth={1.5} aria-hidden />
                  </Link>
                </li>
              ))}
            </ol>
          </div>
          <div className="s-foot__about">
            <Link href="/" aria-label={`${SITE_NAME} home`} className="s-foot__brand">
              <LogoMark />
              <span>{SITE_NAME}</span>
            </Link>
            <p className="s-foot__line">One platform for your data, infrastructure and intelligence.</p>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title} className="s-foot__col">
              <h2>{col.title}</h2>
              <ul>
                {col.links.map(([label, href]) => (
                  <li key={label}>
                    <Link href={href} className="s-foot__link">
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <p className="s-foot__mark" aria-hidden>
          {SITE_NAME}
        </p>

        <div className="s-legal">
          <p>© 2026 {SITE_NAME}</p>
          <ul>
            {LEGAL.map(([label, href]) => (
              <li key={label}>
                <Link href={href}>{label}</Link>
              </li>
            ))}
            <li>
              <a
                href={LINKEDIN_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${SITE_NAME} on LinkedIn (opens in a new tab)`}
              >
                <Linkedin className="size-4" strokeWidth={1.5} aria-hidden />
              </a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}