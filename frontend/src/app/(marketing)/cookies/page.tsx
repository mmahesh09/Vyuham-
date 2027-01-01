import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { COOKIE_NOTICE_KEY, openGraph } from "@/lib/site";

const UPDATED = "29 December 2026";

const TITLE = "Cookie Policy";
const DESCRIPTION =
  "Vyuham sets one essential cookie to keep you signed in, plus short-lived ones while you sign in. No advertising cookies, and our analytics store nothing in your browser.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/cookies" },
  openGraph: openGraph("/cookies", TITLE, DESCRIPTION),
};

const SECTIONS = [
  ["summary", "The short version"],
  ["what", "What cookies are"],
  ["we-use", "Cookies we set"],
  ["storage", "What we keep in your browser"],
  ["analytics", "Analytics"],
  ["consent", "Why there is no consent banner"],
  ["control", "Clearing or blocking cookies"],
  ["changes", "Changes and contact"],
] as const;

const COOKIES = [
  {
    name: "better-auth.session_token",
    purpose: "Keeps you signed in. Without it you couldn't use the app.",
    lifetime: "7 days without use, or until you log out",
  },
  {
    name: "Sign-in helpers (OAuth state, passkey and two-factor challenges)",
    purpose: "Only while you sign in with Google or Apple, a passkey or a two-factor code: they tie the steps of that one sign-in together.",
    lifetime: "Minutes; deleted when the sign-in finishes",
  },
];

function H2({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="s-h3 scroll-mt-24 pt-[var(--space-xl)]">
      {children}
    </h2>
  );
}

const p = "text-[16px] leading-[1.7] text-muted";
const li = "text-[16px] leading-[1.7] text-muted";

export default function CookiesPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />

      <main className="s-container s-pad-top-l s-pad-bottom grid gap-[var(--space-2xl)] lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <ul className="sticky top-[96px] flex flex-col gap-[var(--space-2xs)]">
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} className="s-nav__link min-h-9 px-0">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <article className="flex min-w-0 max-w-[68ch] flex-col gap-[var(--space-lg)]">
          <div className="flex flex-col gap-3">
            <p className="s-small">Last updated {UPDATED}</p>
            <h1 className="s-h1 s-h1--s">Cookie Policy</h1>
            <p className={p}>
              This page lists every cookie Vyuham sets and everything it keeps in your browser. It adds detail to section 12 of the{" "}
              <Link href="/privacy#cookies" className="s-link">
                Privacy Policy
              </Link>
              .
            </p>
          </div>

          <section id="summary" aria-labelledby="summary-h" className="scroll-mt-24 rounded-[var(--radius-card)] bg-surface p-[var(--space-xl)]">
            <h2 id="summary-h" className="mb-4 font-display text-[20px] font-semibold">
              The short version
            </h2>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[16px] text-muted">
              <li>One essential cookie keeps you signed in. A few more exist for minutes while you sign in.</li>
              <li>No advertising cookies, no tracking pixels, no third-party cookies.</li>
              <li>Our analytics keep nothing in your browser: no cookies and no local storage.</li>
            </ul>
          </section>

          <H2 id="what">1. What cookies are</H2>
          <p className={p}>
            A cookie is a small piece of text a website asks your browser to keep and send back on later visits. Sites use them to remember
            that you are signed in, to keep settings, or (not here) to follow you across the web.
          </p>

          <H2 id="we-use">2. Cookies we set</H2>
          <p className={p}>
            All of them are first-party (set by this site, read only by this site), essential, and marked HttpOnly and Secure, so page
            scripts can&apos;t read them and they only travel over HTTPS. On HTTPS their names carry the <code>__Secure-</code> prefix.
          </p>
          <div className="overflow-x-auto">
            <table className="s-index min-w-[520px]">
              <thead>
                <tr>
                  <th scope="col">Cookie</th>
                  <th scope="col">Why</th>
                  <th scope="col">How long</th>
                </tr>
              </thead>
              <tbody className="text-muted">
                {COOKIES.map((c) => (
                  <tr key={c.name} className="border-t border-line align-top">
                    <td className="s-num text-text">{c.name}</td>
                    <td>{c.purpose}</td>
                    <td>{c.lifetime}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <H2 id="storage">3. What we keep in your browser</H2>
          <p className={p}>Besides cookies, the site keeps a few small values in your browser&apos;s local storage. They never leave your device:</p>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li className={li}>
              <code className="text-text">{COOKIE_NOTICE_KEY}</code>: remembers that you closed the cookie notice, so it doesn&apos;t
              come back.
            </li>
            <li className={li}>
              <code className="text-text">vyuham-site-theme</code>: remembers whether you chose the light or dark look.
            </li>
            <li className={li}>
              In the signed-in app: layout preferences (which panels are open), your recent questions, the SQL Lab tabs you had open, and
              whether you have seen the guided tour.
            </li>
          </ul>

          <H2 id="analytics">4. Analytics</H2>
          <p className={p}>
            We use Vercel Web Analytics to count page views, referring sites, device types and approximate countries in aggregate. It
            doesn&apos;t set cookies and doesn&apos;t follow you to other sites.
          </p>
          <p className={p}>
            We also use Umami Cloud on our public pages to count visits, referring sites, device types and approximate countries. It
            doesn&apos;t set cookies either.
          </p>
          <p className={p}>
            We use PostHog to see which pages and buttons are used and to catch errors. We run it without cookies or local storage, so it
            can&apos;t recognise you from one page load to the next while you are signed out. Session recording is off. Earlier versions of
            this site did store a PostHog cookie; it is deleted when you next open the site. When you are signed in, PostHog receives a
            user ID but not your name or email, as section 7 of the{" "}
            <Link href="/privacy#sharing" className="s-link">
              Privacy Policy
            </Link>{" "}
            explains.
          </p>

          <H2 id="consent">5. Why there is no consent banner</H2>
          <p className={p}>
            Consent is needed for cookies that aren&apos;t essential. Everything above is either needed to sign you in or stays on your
            device, so there is nothing to accept or reject. The notice you may have seen only tells you this. If we ever add a cookie that
            isn&apos;t essential, we will ask first and update this page.
          </p>

          <H2 id="control">6. Clearing or blocking cookies</H2>
          <p className={p}>
            Your browser&apos;s settings let you see, delete and block cookies, for this site or for all sites. If you block the session
            cookie, the public website still works but you won&apos;t be able to sign in. Clearing site data also brings back the cookie
            notice.
          </p>

          <H2 id="changes">7. Changes and contact</H2>
          <p className={p}>
            We update this page whenever the list changes, and change the date at the top. Questions go to the contact details in the{" "}
            <Link href="/privacy#contact" className="s-link">
              Privacy Policy
            </Link>{" "}
            or the{" "}
            <Link href="/support-center#contact" className="s-link">
              support center
            </Link>
            .
          </p>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
