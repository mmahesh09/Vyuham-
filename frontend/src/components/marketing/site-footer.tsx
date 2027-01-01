import { Linkedin } from "lucide-react";
import Link from "next/link";

import { LogoMark } from "@/components/layout/logo";
import { CookieSettingsButton } from "@/components/marketing/cookie-consent";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { StatusBadge } from "@/components/ui/status-badge";
import { FOOTER } from "@/content/navigation";
import { LINKEDIN_URL, SITE_NAME } from "@/lib/site";

import "./site-footer.css";

type LinkList = [label: string, href: string][];

const LEGAL: LinkList = [
  ["Privacy", "/privacy"],
  ["Cookies", "/cookie-policy"],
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
          Get started free
        </TrackedLink>
        <TrackedLink place={place} href="/try" className="s-btn s-btn--ghost">
          Try it with sample data
        </TrackedLink>
      </div>
    </section>
  );
}

/**
 * The site footer for every marketing page, laid out like modal.com's: the closing ask, then the name and five columns
 * of links over a ruled last row. A page that ends on its own close passes `showCta={false}` and renders <FooterCta> itself.
 */
export function SiteFooter({ showCta = true, close }: { showCta?: boolean; close?: React.ReactNode }) {
  return (
    <footer className="mt-auto">
      <div className="s-container">{close ?? (showCta && <FooterCta />)}</div>

      <div className="f-panel">
        <div className="f-in">
          <nav aria-label="Footer" className="f-links">
            <Link href="/" aria-label={`${SITE_NAME} home`} className="f-name">
              <LogoMark className="size-9" /> {SITE_NAME}
            </Link>
            {FOOTER.map((col) => (
              <div key={col.title}>
                <h2>{col.title}</h2>
                <ul>
                  {col.links.map(([label, href, feature]) => (
                    <li key={label}>
                      <Link href={href}>
                        {label} {feature && <StatusBadge feature={feature} />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <div className="f-legal">
            <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" aria-label={`${SITE_NAME} on LinkedIn (opens in a new tab)`} className="f-social">
              <Linkedin strokeWidth={1.75} aria-hidden />
            </a>
            <ul>
              {LEGAL.map(([label, href]) => (
                <li key={label}>
                  <Link href={href}>{label}</Link>
                </li>
              ))}
              <li>
                <CookieSettingsButton />
              </li>
            </ul>
            <p>© {SITE_NAME} {new Date().getFullYear()}</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
