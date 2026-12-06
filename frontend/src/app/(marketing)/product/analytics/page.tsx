import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";

const PATH = "/product/analytics";
const TITLE = "Ask your data in plain English: analytics and dashboards that explain";
const DESCRIPTION =
  "Vyuham's analytics workspace answers plain-English questions with a chart and a one-line headline, worked out by a real query. Dashboards, templates, alerts and share links, with masking that holds everywhere.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product and the homepage FAQ. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "Vyuham, for analytics teams",
  breadcrumb: "Analytics",
  headline: "Ask in plain English. Share the answer.",
  lead: "Type a question and get the chart with a one-line headline, worked out by a real query on your data. Then put it on a dashboard everyone reads.",
  shot: {
    src: "/product/ask.webp",
    width: 2400,
    height: 1239,
    alt: "Ask in Vyuham: the question “revenue by channel” answered with “Direct leads with 41% of total revenue” and a bar chart by channel.",
    caption: "“Revenue by channel”, answered with a headline and the chart.",
  },
  figure: {
    name: "masking",
    title: "Masked by role",
    heading: "Everyone asks. Not everyone sees everything.",
    text: "Owners always see full values. Masking policies set what other roles and shared links see of columns such as emails and phone numbers, and they hold in answers, dashboards, exports and AI requests alike, because they are applied inside the query engine.",
  },
  featuresTitle: "What analysts and managers get",
  features: [
    ["Ask in plain English", "Type “revenue by month” and get the chart with a one-line headline. Every number in the sentence comes from a real query you can open."],
    ["Dashboards that explain", "Every chart opens with a sentence saying what changed, and one date filter moves them all. Variables, auto-refresh, annotations and pivot tables are built in."],
    ["Templates", "Sales, startup metrics and expenses. Map your columns once and get the whole dashboard, then lay it out freely in Dashboard Lab."],
    ["Metrics catalog", "Agreed definitions your whole workspace can rely on, with search, tags, usage and lineage, and a guard against duplicate definitions."],
    ["Alerts and reports", "“Tell me when revenue over the last 7 days drops below 50,000.” Dashboard PDFs and Excel or CSV exports go out on a schedule."],
    ["Share links", "Send a read-only dashboard to people outside the workspace. Masked columns stay masked, and you can turn a link off at any time."],
  ],
  limits: [
    "Plain-English questions follow rules, so they handle totals, rankings, trends and breakdowns better than open-ended questions. Use the SQL Workbench for the rest.",
    "Google Sheets isn't connected yet. Upload Excel or CSV, or connect a database.",
  ],
  faq: [
    {
      q: "Is this an AI chatbot?",
      a: "No. Plain-English questions use rules and a real query, so every number comes from your data, and you can open the query behind an answer. AI is used for SQL help and for drafting pipelines, only when it is switched on.",
    },
    {
      q: "What kinds of questions work best?",
      a: "Totals, rankings, trends and breakdowns, such as “revenue by month”, “top 10 products by orders” or “revenue by channel last quarter”. For anything more open-ended, the SQL Workbench is there.",
    },
    {
      q: "Can I share a dashboard with someone outside my team?",
      a: "Yes, with a read-only share link. Masked columns stay masked for anyone who opens it, and you can turn the link off at any time.",
    },
    {
      q: "Do I need a database to start?",
      a: "No. Upload an Excel or CSV file, or try the sample data, and ask your first question straight away.",
    },
    {
      q: "Where does the data come from?",
      a: "Uploaded files, connected PostgreSQL, MySQL, SQL Server or Amazon Redshift databases, and the Gold tables your engineers build in Kaveri, all in one workspace.",
    },
  ],
  other: { href: "/product/data-engineering", text: "See how engineers build the tables behind the answers" },
  close: "Upload a file and ask your first question.",
};

export default function AnalyticsPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
