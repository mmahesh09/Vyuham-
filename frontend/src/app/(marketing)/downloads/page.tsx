import type { Metadata } from "next";

import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteHeader } from "@/components/marketing/site-header";

const TITLE =
  "Downloads: Vyuham for Windows and for your own server, coming soon";
const DESCRIPTION =
  "Vyuham for Windows, for using it offline with your data on your own PC, and a release for running the whole platform on your own server are coming soon.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/downloads" },
  // Nothing to download yet, so no page links here and search engines skip it. When a download ships, remove this and
  // add /downloads back to site-nav.tsx, site-footer.tsx and sitemap.ts.
  robots: { index: false },
  openGraph: {
    type: "website",
    url: "/downloads",
    title: TITLE,
    description: DESCRIPTION,
  },
};

/** Both downloads are not out yet. When one ships, put its download button back where its "Coming soon" note is. */
function ComingSoon() {
  return (
    <p className="s-small">
      <strong className="font-medium text-[var(--color-ink)]">
        Coming soon.
      </strong>{" "}
      Until then, use Vyuham in your browser.
    </p>
  );
}

export default function DownloadsPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@graph": [
            breadcrumbs([
              ["Home", "/"],
              ["Downloads", "/downloads"],
            ]),
          ],
        }}
      />
      <SiteHeader />
      <main className="flex-1">
        <section aria-labelledby="dl-title" className="s-hero">
          <div className="s-container">
            <div className="s-stack-lg s-measure">
              <h1 id="dl-title" className="s-h1 s-h1--s">
                Run Vyuham on your own machine. Coming soon.
              </h1>
              <p className="s-lead">
                A Windows app you can use offline, with your data on your PC,
                and a release for running the whole platform on a server you
                control. Neither is ready to download yet.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="win-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-md">
              <h2 id="win-title" className="s-h2">
                Vyuham for Windows
              </h2>
              <ComingSoon />
            </div>
            <div className="col-span-12 lg:col-start-7 lg:col-span-6 s-stack-md">
              <p className="s-lead">
                Everything runs on your PC. No internet, no online account, no
                servers.
              </p>
              <p className="s-body">
                Datasets, queries, dashboards and your account stay in your
                Windows user folder and survive updates and uninstalls. Sign in
                with an email and password that never leave the computer.
              </p>
              <dl className="s-meta">
                <dt>Works on</dt>
                <dd>Windows 10 or 11, 64-bit</dd>
                <dt>Needs</dt>
                <dd>About 1 GB of disk space</dd>
                <dt>Offline</dt>
                <dd>Uploads, Ask, dashboards, SQL, pipelines</dd>
                <dt>Not offline</dt>
                <dd>AI features, Google sign-in, emails</dd>
              </dl>
              <p className="s-small">
                The feedback you write in the app reaches the Vyuham team, with
                a random install id and never your name or email. Anonymous
                usage and error reports can be turned off under Help → Send
                anonymous usage data.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="srv-title" className="s-section s-rule">
          <div className="s-container s-grid">
            <div className="col-span-12 lg:col-span-5 s-stack-md">
              <h2 id="srv-title" className="s-h2">
                On your own server
              </h2>
              <ComingSoon />
            </div>
            <div className="col-span-12 lg:col-start-7 lg:col-span-6 s-stack-md">
              <p className="s-lead">
                The whole platform for your team, on a machine you control.
              </p>
              <p className="s-body">
                The app, its Postgres database and the background jobs start
                with one Docker Compose command. Your data never has to leave
                your network, and your team signs in from their browsers.
              </p>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter
        close={
          <FooterCta
            place="downloads"
            title="Rather not install anything? Use Vyuham in your browser."
          />
        }
      />
    </div>
  );
}
