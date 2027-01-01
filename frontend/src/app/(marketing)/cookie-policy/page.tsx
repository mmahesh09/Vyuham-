import type { Metadata } from "next";
import Link from "next/link";

import { CookieSettingsButton } from "@/components/marketing/cookie-consent";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { CONSENT_DAYS, CONSENT_KEY } from "@/lib/consent";
import { LEGAL } from "@/lib/legal";
import { openGraph } from "@/lib/site";

const UPDATED = "2 January 2027";

const TITLE = "Cookie Policy";
const DESCRIPTION =
  "What Vyuham keeps in your browser, why, and for how long. Analytics stay off until you accept them, and you can change your choice at any time.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/cookie-policy" },
  openGraph: openGraph("/cookie-policy", TITLE, DESCRIPTION),
};

const SECTIONS = [
  ["summary", "The short version"],
  ["what", "What cookies are"],
  ["why", "Why we use them"],
  ["types", "The four types"],
  ["necessary", "Strictly necessary"],
  ["analytics", "Analytics"],
  ["functional", "Functional"],
  ["marketing", "Marketing"],
  ["third-party", "Third-party cookies"],
  ["duration", "How long they last"],
  ["manage", "Changing your choice"],
  ["control", "Your browser's controls"],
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

/** Everything kept in the browser besides cookies. Add a row whenever the site stores something new. */
const STORED = [
  { name: CONSENT_KEY, type: "Strictly necessary", purpose: "Your cookie choice, with its date and time.", lifetime: `We ask again after ${CONSENT_DAYS} days` },
  { name: "vyuham-site-theme, vyuham-app-mode", type: "Strictly necessary", purpose: "The light or dark look you picked.", lifetime: "Until you clear it" },
  {
    name: "App settings",
    type: "Strictly necessary",
    purpose:
      "In the signed-in app: open panels, recent questions, SQL Lab tabs, the notebook time limit and whether you have seen the tour. The app shows them back to you.",
    lifetime: "Until you clear them",
  },
  { name: "Invitation in progress", type: "Strictly necessary", purpose: "The invitation you opened, so you can join after you sign in.", lifetime: "Until you close the tab" },
  { name: "vyuham:ask", type: "Functional", purpose: "Your Ask Vyuham chat, so it is still there on the next page.", lifetime: "Until you close the tab" },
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

        <article className="flex min-w-0 max-w-[60ch] flex-col gap-[var(--space-lg)]">
          <div className="flex flex-col gap-3">
            <p className="s-small">Last updated {UPDATED}</p>
            <h1 className="s-h1 s-h1--s">Cookie Policy</h1>
            <p className={p}>
              This page lists every cookie Vyuham sets and everything else it keeps in your browser. It adds detail to section 12 of the{" "}
              <Link href="/privacy#cookies" className="s-link">
                Privacy Policy
              </Link>
            </p>
          </div>

          <section id="summary" aria-labelledby="summary-h" className="scroll-mt-24 rounded-[var(--radius-card)] bg-surface p-[var(--space-lg)]">
            <h2 id="summary-h" className="mb-4 font-display text-[20px] font-medium">
              The short version
            </h2>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[16px] text-muted">
              <li>One necessary cookie keeps you signed in. A few more exist for minutes while you sign in.</li>
              <li>Analytics and saved chat are off until you turn them on.</li>
              <li>We use no advertising cookies and no tracking pixels.</li>
            </ul>
            <CookieSettingsButton className="s-btn s-btn--ghost s-btn--s mt-5">Cookie settings</CookieSettingsButton>
          </section>

          <H2 id="what">1. What cookies are</H2>
          <p className={p}>
            A cookie is a small piece of text a website asks your browser to keep and send back on later visits. Browsers can also keep values
            that are not sent back, called local storage and session storage. This page covers all three.
          </p>

          <H2 id="why">2. Why we use them</H2>
          <p className={p}>
            To keep you signed in, to remember the choices you make, and, only if you agree, to learn which pages are used and where errors happen.
          </p>

          <H2 id="types">3. The four types</H2>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li className={li}>
              <strong className="text-text">Strictly necessary</strong>: the site or the app can&apos;t work properly without them. Always on.
            </li>
            <li className={li}>
              <strong className="text-text">Analytics</strong>: show us how the site is used. Off until you accept.
            </li>
            <li className={li}>
              <strong className="text-text">Functional</strong>: extra convenience. Off until you accept.
            </li>
            <li className={li}>
              <strong className="text-text">Marketing</strong>: advertising. We don&apos;t use any.
            </li>
          </ul>

          <H2 id="necessary">4. Strictly necessary</H2>
          <p className={p}>
            These cookies are set by this site and read only by this site. They are marked HttpOnly and Secure, so page scripts can&apos;t read
            them and they only travel over HTTPS. On HTTPS their names carry the <code>__Secure-</code> prefix.
          </p>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Cookies we set">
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
          <p className={p}>We also keep these values in your browser&apos;s storage. They are not sent to us:</p>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Values kept in your browser">
            <table className="s-index min-w-[600px]">
              <thead>
                <tr>
                  <th scope="col">Value</th>
                  <th scope="col">Type</th>
                  <th scope="col">Why</th>
                  <th scope="col">How long</th>
                </tr>
              </thead>
              <tbody className="text-muted">
                {STORED.map((c) => (
                  <tr key={c.name} className="border-t border-line align-top">
                    <td className="s-num text-text">{c.name}</td>
                    <td>{c.type}</td>
                    <td>{c.purpose}</td>
                    <td>{c.lifetime}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <H2 id="analytics">5. Analytics</H2>
          <p className={p}>If you accept, this site loads three services. None of them sets a cookie here. Until you accept, none of them is loaded.</p>
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li className={li}>
              <strong className="text-text">Vercel Web Analytics</strong> counts page views, referring sites, device types and approximate
              countries, and which main buttons are used.
            </li>
            <li className={li}>
              <strong className="text-text">Umami Cloud</strong> counts the same kinds of visits, on our public pages only.
            </li>
            <li className={li}>
              <strong className="text-text">PostHog</strong> shows which pages and buttons are used and reports errors. Session recording is off.
              While you are signed in it receives a user ID, but not your name or email.
            </li>
          </ul>
          <p className={p}>
            Our own server also reports errors and which features an account uses. That does not use your browser, so this choice doesn&apos;t
            change it. Section 7 of the{" "}
            <Link href="/privacy#sharing" className="s-link">
              Privacy Policy
            </Link>{" "}
            explains it.
          </p>

          <H2 id="functional">6. Functional</H2>
          <p className={p}>
            If you accept, your Ask Vyuham chat is kept while you move between pages, and deleted when you close the tab. If you don&apos;t, the
            chat still works but starts again when you reload or come back.
          </p>

          <H2 id="marketing">7. Marketing</H2>
          <p className={p}>We don&apos;t use advertising or marketing cookies. If that ever changes, we will ask you first and update this page.</p>

          <H2 id="third-party">8. Third-party cookies</H2>
          <p className={p}>
            No other company sets cookies through this site. If you accept analytics, your browser downloads Umami&apos;s script from its own
            server, so Umami receives your IP address as any website does. Links that lead to other sites, such as LinkedIn, follow those
            sites&apos; own policies.
          </p>

          <H2 id="duration">9. How long they last</H2>
          <p className={p}>
            The tables in section 4 give the time for each one. Your cookie choice is kept for {CONSENT_DAYS} days. After that, or if a type
            starts to cover something new, we ask again.
          </p>

          <H2 id="manage">10. Changing your choice</H2>
          <p className={p}>
            Open Cookie settings here or at the bottom of any public page. A new choice applies at once: if you turn analytics off, nothing more
            is sent from your browser, and if you turn functional off, the saved chat is deleted.
          </p>
          <div>
            <CookieSettingsButton className="s-btn s-btn--ghost s-btn--s">Cookie settings</CookieSettingsButton>
          </div>

          <H2 id="control">11. Your browser&apos;s controls</H2>
          <p className={p}>
            Your browser&apos;s privacy settings let you see, delete and block cookies, for this site or for all sites. If you block the sign-in
            cookie, the public website still works but you won&apos;t be able to sign in. If you clear this site&apos;s data, we ask for your
            choice again.
          </p>

          <H2 id="changes">12. Changes and contact</H2>
          <p className={p}>
            We update this page whenever the list changes, and change the date at the top. For questions,{" "}
            {LEGAL.grievanceEmail ? <>email {LEGAL.grievanceEmail} or </> : null}
            write to us through the{" "}
            <Link href="/support-center#contact" className="s-link">
              support center
            </Link>
          </p>
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
