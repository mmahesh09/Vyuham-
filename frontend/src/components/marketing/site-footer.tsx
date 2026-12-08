import { Linkedin } from "lucide-react";
import Link from "next/link";

import { LogoMark } from "@/components/layout/logo";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { LINKEDIN_URL, SITE_NAME } from "@/lib/site";

type LinkList = [label: string, href: string][];

const COLUMNS: { title: string; links: LinkList }[] = [
  {
    title: "Product",
    links: [
      ["Try Vyuham", "/try"],
      ["Features", "/#engineering"],
      ["Pricing", "/pricing"],
      ["Compare", "/pricing#compare"],
      ["Log in", "/login"],
    ],
  },
  {
    title: "Platform",
    links: [
      ["Vyuham: ask and dashboards", "/product/analytics"],
      ["Kaveri: pipelines and SQL", "/product/data-engineering"],
      ["Integrations", "/integrations"],
      ["PostgreSQL", "/integrations/postgresql"],
      ["MySQL and MariaDB", "/integrations/mysql"],
      ["SQL Server", "/integrations/sql-server"],
      ["Amazon Redshift", "/integrations/redshift"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About", "/about"],
      ["Blog", "/blog"],
      ["Connect a database", "/#databases"],
      ["FAQ", "/#faq"],
    ],
  },
  {
    title: "Support",
    links: [
      ["Support center", "/support-center"],
      ["Help center", "/help"],
      ["Contact support", "/support-center#contact"],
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
 * The site footer for every marketing page: the closing ask, then a mast (the wordmark large over the links)
 * and the legal row. A page that ends on its own close passes `showCta={false}` and renders <FooterCta> itself.
 */
export function SiteFooter({ showCta = true, close }: { showCta?: boolean; close?: React.ReactNode }) {
  return (
    <footer className="mt-auto">
      <div className="s-container">
        {close ?? (showCta && <FooterCta />)}

        <div className="s-mast-row">
          <Link href="/" aria-label={`${SITE_NAME} home`} className="s-mast">
            <LogoMark />
            <span>{SITE_NAME}</span>
          </Link>
        </div>

        <nav aria-label="Footer" className="s-foot">
          <div className="s-foot__about s-stack-md">
            <p className="s-body">Analytics and data engineering in one workspace.</p>
            <p>
              <Link href="/status" className="s-link text-[14px]">
                System status
              </Link>
            </p>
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
