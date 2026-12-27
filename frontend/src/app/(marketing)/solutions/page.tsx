import type { Metadata } from "next";

import { JsonLd, breadcrumbs } from "@/components/marketing/json-ld";
import { Actions } from "@/components/marketing/light-home";
import { NavFigure } from "@/components/marketing/nav-figure";
import { SiteFooter } from "@/components/marketing/site-footer";
import { SiteNav } from "@/components/marketing/site-nav";
import type { NavFigureKind } from "@/content/navigation";

import "@/components/marketing/light-home.css";
import "./solutions.css";

const TITLE = "Solutions: SaaS, finance, sales and operational analytics";
const DESCRIPTION = "What Vyuham shows SaaS, finance, sales and operations teams, from ready-made dashboards to alerts, on their own data.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/solutions" },
  openGraph: { type: "website", url: "/solutions", title: TITLE, description: DESCRIPTION },
};

/** `shows` lists the charts of the real templates (backend/app/templates.py). Operations has no template, and says so. */
const SOLUTIONS: { id: NavFigureKind; name: string; text: string; listed: string; shows: string[]; ask: string }[] = [
  {
    id: "saas",
    name: "SaaS Analytics",
    text: "Map your billing export to the Startup metrics template once. Recurring revenue, burn and paying customers then stay on one page, and a forecast can continue the line.",
    listed: "In the Startup metrics template",
    shows: ["MRR growth", "Burn per month", "Customers per month", "Revenue by plan"],
    ask: "Revenue by plan last quarter",
  },
  {
    id: "finance",
    name: "Finance Analytics",
    text: "See spending by category and vendor, agree each definition in the metrics catalog, and send the month’s figures as PDF, Excel or CSV on a schedule.",
    listed: "In the Expenses template",
    shows: ["Spend by category", "Spend over time", "Top vendors", "Category share"],
    ask: "Top 10 vendors by amount",
  },
  {
    id: "sales",
    name: "Sales Analytics",
    text: "Follow revenue by product, customer and region. When a month moves, open Why on the chart to see which part of the business moved it.",
    listed: "In the Sales template",
    shows: ["Revenue over time", "Revenue by product", "Top customers", "Revenue by region"],
    ask: "Revenue by region this year",
  },
  {
    id: "operations",
    name: "Operational Analytics",
    text: "Operations rarely fit a template, so this starts from your own tables. Refresh them on a schedule, hold back rows that fail a check, and hear about it when a figure leaves its usual range.",
    listed: "Built on your own tables",
    shows: ["Scheduled refreshes", "Quality checks on every run", "Unusual points flagged", "Alerts by email or webhook"],
    ask: "Orders by status this week",
  },
];

export default function SolutionsPage() {
  return (
    <div className="d-home v-page">
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [breadcrumbs([["Home", "/"], ["Solutions", "/solutions"]])] }} />
      <a href="#content" className="d-skip">
        Skip to content
      </a>
      <SiteNav />
      <main id="content">
        <section aria-labelledby="solutions-title" className="d-in v-hero">
          <h1 id="solutions-title" className="d-h1">
            The figures each team answers for
          </h1>
          <div>
            <p className="d-lead">One workspace serves them all, so finance and sales read revenue from the same table, under the same rules.</p>
            <Actions place="solutions" more={{ href: "/try", label: "Try with sample data" }} />
          </div>
        </section>
        {SOLUTIONS.map(({ id, name, text, listed, shows, ask }) => (
          <section key={id} id={id} aria-labelledby={`${id}-title`} className="d-in v-row">
            <NavFigure kind={id} />
            <div>
              <h2 id={`${id}-title`} className="d-h2">
                {name}
              </h2>
              <p className="d-lead">{text}</p>
            </div>
            <div>
              <h3>{listed}</h3>
              <ul>
                {shows.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
              <h3>A question to ask</h3>
              <p>“{ask}”</p>
            </div>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
