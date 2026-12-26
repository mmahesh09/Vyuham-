import type { Metadata } from "next";
import Link from "next/link";

import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";
import { ContactForm } from "@/features/contact/contact-form";

const TITLE = "Contact the Vyuham team";
const DESCRIPTION = "Ask about the Enterprise plan, a pilot, security or running Vyuham on your own server. No account needed.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/contact" },
  openGraph: { type: "website", url: "/contact", title: TITLE, description: DESCRIPTION },
};

export default function ContactPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            breadcrumbs([
              ["Home", "/"],
              ["Contact", "/contact"],
            ]),
          ],
        }}
      />
      <SiteHeader />
      <main className="flex-1">
        <section aria-labelledby="contact-title" className="s-hero">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-lg">
              <h1 id="contact-title" className="s-h1 s-h1--s">
                Talk to the team
              </h1>
              <p className="s-lead">
                Ask about the Enterprise plan, a pilot, security or running Vyuham on your own server. You don&apos;t need an
                account, and we reply by email.
              </p>
              <p className="s-body">
                Already use Vyuham? Send a request from{" "}
                <Link href="/support" className="s-link">
                  Help &amp; support
                </Link>{" "}
                in the app, so we can see the workspace you&apos;re asking about. For how-to questions, start with the{" "}
                <Link href="/docs" className="s-link">
                  documentation
                </Link>
                .
              </p>
            </div>
            <div className="col-span-12 min-w-0 lg:col-start-7 lg:col-span-6">
              <ContactForm />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
