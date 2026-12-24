import { ArrowUpRight, Linkedin } from "lucide-react";
import Link from "next/link";

import { LogoMark } from "@/components/layout/logo";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { AREAS, type AreaSlug } from "@/content/platform";
import { LINKEDIN_URL, SITE_NAME } from "@/lib/site";

import "./site-footer.css";

type LinkList = [label: string, href: string][];

/** Each platform area (src/content/platform.ts) drawn small: rows flowing into a Gold table, and a chart. */
const ART: Record<AreaSlug, React.ReactNode> = {
  "data-engineering": (
    <>
      <path className="f-art__flow" d="M36 70H290" />
      {[0, 88, 176].map((x) => (
        <rect key={x} className="f-art__ink" x={x} y={42} width={56} height={56} rx={17} />
      ))}
      {[14, 54, 94].map((y) => (
        <rect key={y} className="f-art__accent" x={264} y={y} width={56} height={32} rx={9} />
      ))}
    </>
  ),
  analytics: (
    <>
      {[46, 74, 60, 92, 128].map((h, i) => (
        <rect key={h} className={i === 4 ? "f-art__bar f-art__accent" : "f-art__bar f-art__ink"} style={{ "--i": i } as React.CSSProperties} x={i * 66} y={140 - h} width={52} height={h} rx={12} />
      ))}
    </>
  ),
};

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
 * The site footer for every marketing page: the closing ask, then a raised panel with the two platform areas as
 * drawn cards, the links and the legal row. A page that ends on its
 * own close passes `showCta={false}` and renders <FooterCta> itself.
 */
export function SiteFooter({ showCta = true, close }: { showCta?: boolean; close?: React.ReactNode }) {
  return (
    <footer className="mt-auto">
      <div className="s-container">{close ?? (showCta && <FooterCta />)}</div>

      <div className="f-panel">
        <div className="f-in">
          <nav aria-label="Footer">
            <ul className="f-areas">
              {AREAS.map((a) => (
                <li key={a.slug}>
                  <Link href={a.href} className="f-area">
                    <svg viewBox="0 0 320 140" aria-hidden>
                      {ART[a.slug]}
                    </svg>
                    <span className="f-area__name">
                      {a.name} <ArrowUpRight strokeWidth={1.75} aria-hidden />
                    </span>
                    <span>{a.summary}</span>
                  </Link>
                </li>
              ))}
            </ul>

            <div className="f-links">
              <div className="f-about">
                <Link href="/" aria-label={`${SITE_NAME} home`}>
                  <LogoMark className="size-14" />
                </Link>
                <p>One platform for your data, infrastructure and intelligence.</p>
                <a
                  href={LINKEDIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${SITE_NAME} on LinkedIn (opens in a new tab)`}
                  className="f-social"
                >
                  <Linkedin className="size-4" strokeWidth={1.75} aria-hidden /> LinkedIn
                </a>
              </div>
              {COLUMNS.map((col) => (
                <div key={col.title}>
                  <h2>{col.title}</h2>
                  <ul>
                    {col.links.map(([label, href]) => (
                      <li key={label}>
                        <Link href={href}>{label}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </nav>

          <div className="f-legal">
            <p>© 2026 {SITE_NAME}</p>
            <ul>
              {LEGAL.map(([label, href]) => (
                <li key={label}>
                  <Link href={href}>{label}</Link>
                </li>
              ))}
            </ul>
            <a href="#">Back to top</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
