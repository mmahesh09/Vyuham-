import { ArrowRight, Linkedin } from "lucide-react";
import Link from "next/link";

import { LogoMark } from "@/components/layout/logo";
import { container, quiet } from "@/components/marketing/tokens";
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
      ["Vyuham: ask and dashboards", "/#analytics"],
      ["Kaveri: pipelines", "/#engineering"],
      ["Kaveri: SQL and dynamic tables", "/#workbench"],
      ["Kaveri: governance and cost", "/#governance"],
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

const ease = "duration-300 ease-[var(--ease-out-quart)]";
const colTitle = "mb-4 font-mono text-[11px] uppercase tracking-[0.12em] text-faint";
const link = `inline-flex min-h-9 items-center text-[13.5px] text-muted transition-colors ${ease} hover:text-text`;

/** The closing call to action: the same next step as everywhere else on the site. */
function FooterCta() {
  return (
    <div className="flex flex-col gap-8 border-b border-line pb-[clamp(48px,6vw,80px)] md:flex-row md:items-end md:justify-between">
      <div>
        <h2 className="font-display max-w-[18ch] text-balance text-[clamp(30px,3.6vw,44px)] font-semibold leading-[1.06] tracking-[-0.03em]">
          <span className="text-text">Your data, one workspace.</span> <span className={quiet}>Start in minutes.</span>
        </h2>
        <p className="mt-4 text-[15px] text-muted">Free during the beta. No card needed.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <TrackedLink
          place="footer"
          href="/signup"
          className="btn-primary inline-flex h-11 items-center gap-2 px-5 text-[15px] font-medium"
        >
          Start free
          <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
        </TrackedLink>
        <TrackedLink place="footer" href="/try" className="btn-ghost inline-flex h-11 items-center gap-1.5 px-5 text-[15px] font-medium">
          Try it with sample data
        </TrackedLink>
      </div>
    </div>
  );
}

/** The site footer for every marketing page: a closing CTA, the links, the legal row and a giant fading wordmark. */
export function SiteFooter({ showCta = true }: { showCta?: boolean }) {
  return (
    <footer className="mt-auto">
      <div>
        <div className="border-t border-line">
          <div className={`${container} pt-[clamp(56px,7vw,96px)]`}>
            {showCta && <FooterCta />}

            <nav
              aria-label="Footer"
              className={`grid grid-cols-2 gap-x-6 gap-y-12 pb-[clamp(48px,6vw,80px)] lg:grid-cols-[1.6fr_repeat(4,1fr)] ${showCta ? "pt-[clamp(48px,6vw,80px)]" : ""}`}
            >
              <div className="col-span-2 lg:col-span-1">
                <Link href="/" aria-label={`${SITE_NAME} home`} className="inline-flex items-center gap-2.5 text-text">
                  <LogoMark />
                  <span className="font-display text-[19px] font-semibold tracking-[-0.03em]">{SITE_NAME}</span>
                </Link>
                <p className="mt-4 max-w-[30ch] text-[14.5px] leading-relaxed text-faint">
                  Analytics and data engineering in one workspace.
                </p>
                <Link
                  href="/status"
                  className={`mt-6 inline-flex items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[12.5px] text-muted transition-colors ${ease} hover:border-line-strong hover:text-text`}
                >
                  <span className="size-1.5 rounded-full bg-success" aria-hidden />
                  System status
                </Link>
              </div>

              {COLUMNS.map((col) => (
                <div key={col.title}>
                  <p className={colTitle}>{col.title}</p>
                  <ul className="flex flex-col">
                    {col.links.map(([label, href]) => (
                      <li key={label}>
                        <Link href={href} className={link}>
                          {label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line py-6 text-[13px] text-faint">
              <p>© 2026 {SITE_NAME}</p>
              <div className="flex items-center gap-5">
                <ul className="flex items-center gap-5">
                  {LEGAL.map(([label, href]) => (
                    <li key={label}>
                      <Link href={href} className={`transition-colors ${ease} hover:text-text`}>
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
                <a
                  href={LINKEDIN_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${SITE_NAME} on LinkedIn (opens in a new tab)`}
                  className={`grid size-9 place-items-center rounded-md border border-line text-muted transition-colors ${ease} hover:border-line-strong hover:text-text`}
                >
                  <Linkedin className="size-4" strokeWidth={1.5} aria-hidden />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* The sign-off: the name, huge and fading into the page, lit from below by the brand's horizon. */}
      <div className="relative isolate h-[clamp(96px,17vw,248px)] overflow-hidden" aria-hidden>
        <div className="cta-glow opacity-50" />
        <p className="absolute inset-x-0 top-0 select-none text-center font-display text-[clamp(120px,22vw,340px)] font-semibold leading-[0.8] tracking-[-0.06em] text-transparent [background-clip:text] [background-image:linear-gradient(to_bottom,color-mix(in_srgb,var(--text)_16%,transparent),transparent_85%)]">
          {SITE_NAME}
        </p>
      </div>
    </footer>
  );
}
