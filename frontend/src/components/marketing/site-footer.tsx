import { ArrowRight, Linkedin } from "lucide-react";
import Link from "next/link";

import { LogoMark } from "@/components/layout/logo";
import { container, quiet } from "@/components/marketing/tokens";
import { LINKEDIN_URL, SITE_NAME } from "@/lib/site";

type LinkList = [label: string, href: string][];

const COLUMNS: { title: string; links: LinkList }[] = [
  {
    title: "Product",
    links: [
      ["Try Vyuham", "/try"],
      ["Features", "/#product"],
      ["Pricing", "/pricing"],
      ["Compare", "/#compare"],
      ["Log in", "/login"],
    ],
  },
  {
    title: "Platform",
    links: [
      ["Vyuham: ask and dashboards", "/#analytics"],
      ["Kaveri: pipelines", "/#pipelines"],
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
  ["Terms", "/terms"],
];

const ease = "duration-300 ease-[var(--ease-out-quart)]";
const colTitle = "mb-5 font-mono text-[12px] font-medium uppercase tracking-[0.08em] text-faint";
const link = `inline-flex min-h-9 items-center text-[15px] font-light text-muted transition-colors ${ease} hover:text-text`;

/** The closing call to action: the same next step as everywhere else on the site. */
function FooterCta() {
  return (
    <div className="flex flex-col gap-8 border-b border-line pb-[clamp(48px,6vw,80px)] md:flex-row md:items-end md:justify-between">
      <div>
        <h2 className="max-w-[18ch] text-balance text-[clamp(30px,3.6vw,48px)] font-semibold leading-[1.05] tracking-[-0.04em]">
          <span className="text-white">Your data, one workspace.</span> <span className={quiet}>Start in minutes.</span>
        </h2>
        <p className="mt-4 text-[15px] font-light text-muted">Free during the beta. No card needed.</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/signup"
          className="btn-primary inline-flex h-12 items-center gap-2 rounded-md px-6 text-[15px] font-semibold"
        >
          Start free
          <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden />
        </Link>
        <Link
          href="/try"
          className="btn-ghost inline-flex h-12 items-center gap-1.5 rounded-md px-6 text-[15px] font-semibold"
        >
          Try it with sample data
        </Link>
      </div>
    </div>
  );
}

/** The site footer for every marketing page: a raised panel with a closing CTA, the links and the legal row. */
export function SiteFooter({ showCta = true }: { showCta?: boolean }) {
  return (
    <footer className="mt-auto">
      <div className="px-2 pt-[clamp(48px,8vw,96px)] sm:px-3">
        <div className="relative isolate mx-auto max-w-[1440px] overflow-hidden rounded-t-[28px] border border-b-0 border-line-strong bg-bg-alt shadow-[inset_0_1px_0_rgba(255,154,61,0.08)] sm:rounded-t-[36px]">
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
                <p className="mt-4 max-w-[30ch] text-[15px] font-light leading-relaxed text-faint">
                  Analytics and data engineering in one workspace.
                </p>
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

            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line py-6 text-[13px] font-light text-faint">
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
    </footer>
  );
}
