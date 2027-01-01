import type { Metadata } from "next";
import Link from "next/link";

import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { LEGAL } from "@/lib/legal";
import { openGraph } from "@/lib/site";

const UPDATED = "27 December 2026";

const TITLE = "Terms of Service";
const DESCRIPTION =
  "The terms for using Vyuham, including your data, acceptable use, the free beta and how accounts can end.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/terms" },
  openGraph: openGraph("/terms", TITLE, DESCRIPTION),
};

const SECTIONS: { title: string; body: React.ReactNode[] }[] = [
  {
    title: "Using Vyuham",
    body: [
      <>You must be at least 18 and able to accept these terms. If you use Vyuham for an organisation, you confirm that you may accept them on its behalf.</>,
      <>Keep your sign-in details safe and tell us if you think someone else has used your account. You are responsible for what happens in your workspace.</>,
    ],
  },
  {
    title: "Your data",
    body: [
      <>Files, database tables, dashboards and other content you bring to Vyuham remain yours. You give us permission to store and process them only to provide the service to you and your team.</>,
      <>You confirm that you have the right to use this data, including any personal data it contains. Our <Link href="/privacy" className="s-link">Privacy Policy</Link> explains how data is handled.</>,
    ],
  },
  {
    title: "Database connections",
    body: [
      <>Connect only databases you are authorised to access. Use a dedicated read-only database user limited to the tables you want to analyse. You remain responsible for your database, its credentials and its firewall settings.</>,
    ],
  },
  {
    title: "Acceptable use",
    body: [
      <>Do not break the law, infringe others&apos; rights, upload malicious code, try to reach another workspace&apos;s data, probe or overload the service, or get around its limits and security controls.</>,
    ],
  },
  {
    title: "Answers and charts",
    body: [
      <>Vyuham calculates results from the data and columns you provide, and it can misread a question or a column. Check important figures before relying on them for financial, legal, tax or other significant decisions.</>,
    ],
  },
  {
    title: "The beta and pricing",
    body: [
      <>Vyuham is free during the beta. Features and limits may change while we build it. We will tell you before paid plans begin, and you won&apos;t be charged unless you choose a paid plan.</>,
    ],
  },
  {
    title: "Availability and liability",
    body: [
      <>The beta is provided &ldquo;as is&rdquo;, without a promise that it will be uninterrupted or error-free. Keep your own copies of important data.</>,
      <>To the extent the law allows, we are not liable for indirect or consequential losses, or for lost profits, revenue or data. Nothing in these terms limits liability that cannot be limited by law.</>,
    ],
  },
  {
    title: "Ending your use",
    body: [
      <>You can stop using Vyuham and delete your account at any time. We may suspend or close an account that breaks these terms or puts the service or other users at risk.</>,
    ],
  },
  {
    title: "Changes and governing law",
    body: [
      <>We may update these terms and will change the date above. For significant changes we will give notice by email or in the app. These terms are governed by the laws of India{LEGAL.courts && <>, and the courts of {LEGAL.courts} have jurisdiction</>}.</>,
    ],
  },
];

export default function TermsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="s-container s-pad-top-l s-pad-bottom flex flex-1 flex-col gap-[var(--space-xl)]">
        <div className="flex max-w-[68ch] flex-col gap-[var(--space-md)]">
          <p className="s-small">Last updated {UPDATED}</p>
          <h1 className="s-h1 s-h1--s">Terms of Service</h1>
          <p className="text-[16px] leading-[1.7] text-muted">
            These terms are an agreement between you and {LEGAL.entity ? <>{LEGAL.entity} (&ldquo;Vyuham&rdquo;, &ldquo;we&rdquo;)</> : <>the operator of Vyuham (&ldquo;Vyuham&rdquo;, &ldquo;we&rdquo;)</>} for using the Vyuham website and app.
          </p>
        </div>

        {SECTIONS.map((section, i) => (
          <section key={section.title} className="flex max-w-[68ch] flex-col gap-[var(--space-sm)]">
            <h2 className="s-h3 pt-[var(--space-lg)]">
              {i + 1}. {section.title}
            </h2>
            {section.body.map((text, j) => (
              <p key={j} className="text-[16px] leading-[1.7] text-muted">
                {text}
              </p>
            ))}
          </section>
        ))}

        <section className="max-w-[68ch] rounded-[var(--radius-card)] bg-surface p-[var(--space-xl)] text-[16px] leading-relaxed text-muted">
          <h2 className="font-semibold text-text">Contact</h2>
          {LEGAL.entity && <p className="mt-2">{LEGAL.entity}</p>}
          {LEGAL.address && <p>{LEGAL.address}</p>}
          {LEGAL.supportEmail && <p>{LEGAL.supportEmail}</p>}
          {!(LEGAL.entity && LEGAL.address) && <p className="mt-2">The registered company name and address are not published yet. They will appear here.</p>}
          <p className="mt-2">
            You can write to us through the <Link href="/support-center#contact" className="s-link">support center</Link> once you are signed in.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
