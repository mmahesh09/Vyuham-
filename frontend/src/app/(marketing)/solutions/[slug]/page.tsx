import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { Actions } from "@/components/marketing/light-home";
import { NavFigure } from "@/components/marketing/nav-figure";
import { FooterCta, SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import { SolutionExample } from "@/components/marketing/solution-examples";
import { SOLUTIONS, solutionBySlug, solutionHref } from "@/content/solutions";
import { openGraph } from "@/lib/site";

import "@/components/marketing/light-home.css";
import "../solutions.css";

export const dynamicParams = false;

type Params = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return SOLUTIONS.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const s = solutionBySlug((await params).slug);
  if (!s) return {};
  const url = solutionHref(s);
  return {
    title: s.metaTitle,
    description: s.description,
    alternates: { canonical: url },
    openGraph: openGraph(url, s.metaTitle, s.description),
  };
}

export default async function SolutionPage({ params }: Params) {
  const s = solutionBySlug((await params).slug);
  if (!s) notFound();
  const sales = s.id === "sales";

  return (
    <div className="d-home v-page">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [breadcrumbs([["Home", "/"], ["Solutions", "/solutions"], [s.name, solutionHref(s)]])] }} />
      <a href="#content" className="d-skip">
        Skip to content
      </a>
      <SiteNav />
      <main id="content">
        <section aria-labelledby="v-title" className="d-in v-hero v-hero--one">
          <div>
            <p className="v-crumb">
              <Link href="/solutions">Solutions</Link> / {s.name}
            </p>
            <h1 id="v-title" className="d-h1">
              {s.headline}
            </h1>
            <p className="d-lead">{s.audience}</p>
            <Actions place={`solutions:${s.slug}`} more={s.more} />
          </div>
          <NavFigure kind={s.id} />
        </section>

        <section aria-labelledby="problem-title" className="d-in v-part v-problem">
          <h2 id="problem-title" className="d-h2">
            {s.problem.title}
          </h2>
          <p className="d-lead">{s.problem.text}</p>
        </section>

        <section id="example" aria-labelledby="example-title" className="d-in v-part">
          <div className="v-head">
            <h2 id="example-title" className="d-h2">
              {s.example.title}
            </h2>
            <p className="d-lead">{s.example.text}</p>
          </div>
          {sales ? (
            <>
              <SolutionExample id={s.id} />
              <figure className="v-shot">
                <Image src="/product/dashboard.webp" alt="The Sales template in Vyuham: revenue, orders, average order and customers, then revenue over time and by product, with filters at the side." width={2400} height={1500} sizes="(min-width: 1480px) 1480px, 100vw" />
                <figcaption>The Sales template in the app, filled with the same sample orders.</figcaption>
              </figure>
            </>
          ) : (
            <div className="x-panel">
              <SolutionExample id={s.id} />
            </div>
          )}
          <p className="x-note">{sales ? "Sample data from our demo shop. These aren’t a customer’s results." : "Illustrative sample data, made up for this page. The company, vendors and figures aren’t real."}</p>
        </section>

        <section aria-labelledby="data-title" className="d-in v-part v-two">
          <div>
            <h2 id="data-title" className="d-h2">
              The data you need
            </h2>
            <p className="d-lead">{s.data.text}</p>
          </div>
          <table className="v-fields">
            <thead>
              <tr>
                <th scope="col">Column</th>
                <th scope="col">What it holds</th>
                <th scope="col">Needed</th>
              </tr>
            </thead>
            <tbody>
              {s.data.fields.map(([name, what, need]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  <td>{what}</td>
                  <td>{need}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section aria-labelledby="ask-title" className="d-in v-part v-two">
          <div>
            <h2 id="ask-title" className="d-h2">
              Questions you can ask
            </h2>
            <p className="d-lead">Type them as they are, with your own column names. Fixed rules read each one and check it against your table.</p>
          </div>
          <ul className="v-asks">
            {s.questions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="kpi-title" className="d-in v-part">
          <h2 id="kpi-title" className="d-h2">
            Figures to keep an eye on
          </h2>
          <dl className="v-kpis">
            {s.metrics.map(([name, how]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{how}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="help-title" className="d-in v-part">
          <h2 id="help-title" className="d-h2">
            {s.help.title}
          </h2>
          <ol className="v-steps">
            {s.help.steps.map(([title, text]) => (
              <li key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
          <p className="v-limit">
            <b>What it doesn’t do.</b> {s.limit}
          </p>
        </section>

        <nav aria-label="Other solutions" className="d-in v-part v-others">
          <h2>Other solutions</h2>
          <ul>
            {SOLUTIONS.filter((o) => o.id !== s.id).map((o) => (
              <li key={o.id}>
                <Link href={solutionHref(o)}>
                  <NavFigure kind={o.id} />
                  <span>{o.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
      <SiteFooter close={<FooterCta place={`solutions:${s.slug}`} title={s.close} />} />
    </div>
  );
}
