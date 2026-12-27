import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";

const PATH = "/product/analytics";
const TITLE = "Unified analytics platform: plain-English questions, dashboards and BI";
const DESCRIPTION =
  "Analytics & BI in Vyuham: ask in plain English and get a chart checked against your tables, then build dashboards with forecasts and a Why panel, a metrics catalog, scheduled reports and share links.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product and the homepage FAQ. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "Analytics & BI, for analysts and managers",
  breadcrumb: "Analytics & BI",
  headline: "Ask in plain English. Share the answer.",
  lead: "Type a question and get the chart with a one-line headline. Vyuham plans it, checks it against your tables, and the answer names the datasets it used. Then put it on a dashboard everyone reads.",
  shot: {
    src: "/product/ask.webp",
    width: 2400,
    height: 1239,
    alt: "Ask in Vyuham: the question “revenue by channel” answered with “Direct leads with 41% of total revenue” and a bar chart by channel.",
    caption: "“Revenue by channel”, answered with a headline and the chart.",
  },
  figure: {
    heading: "Everyone asks. Not everyone sees everything.",
    text: "Owners always see full values. Masking policies set what other roles and shared links see of columns such as emails and phone numbers, and they hold in answers, dashboards, exports and AI requests alike, because they are applied inside the query engine.",
  },
  featuresTitle: "What analysts and managers get",
  features: [
    ["Ask in plain English", "Press ⌘K and type “revenue by month”. Vyuham turns the question into a short plan, checks every column, filter and date in it, and the answer cites the datasets it read. Every number comes from a query you can open."],
    ["Dashboards that explain", "Every chart opens with a sentence saying what changed, and one date filter moves them all. Variables, auto-refresh, annotations and pivot tables are built in."],
    ["Forecasts and “Why did it change”", "Turn on a forecast and a line chart continues with a dashed line and a range, and past points that were far off are flagged. Open Why on a chart to see which segments drove the change between two periods."],
    ["Templates", "Sales, startup metrics and expenses. Map your columns once and get the whole dashboard, then lay it out freely in Dashboard Lab."],
    ["Metrics catalog", "Agreed definitions your whole workspace can rely on. Each metric has versions, tests and an approval step, with search, tags, usage, lineage and a guard against duplicates."],
    ["Alerts and reports", "“Tell me when revenue over the last 7 days drops below 50,000.” Dashboard PDFs and Excel or CSV exports go out on a schedule."],
    ["Share links", "Send a read-only dashboard to people outside the workspace. Masked columns stay masked, and you can turn a link off at any time."],
  ],
  limits: [
    "Ask answers questions a chart can show: totals, rankings, trends and breakdowns. For anything else, use the SQL Workbench.",
    "Forecasts continue the chart's own history. They can't know about a sale, a price change or anything else the data doesn't show.",
    "Google Sheets import works for sheets shared by link and refreshes hourly or daily. Private sheets and live sync aren't supported yet.",
  ],
  roadmap: ["Notebooks for analysis that goes past a chart"],
  faq: [
    {
      q: "Can the AI make up a number?",
      a: "Not when you ask a question. Today questions are read by rules, without an AI model. When AI help is switched on, Claude will return a short plan, not numbers. Either way Vyuham checks every column, filter and date in the plan, runs the query and writes the headline from its result.",
    },
    {
      q: "What does the AI see?",
      a: "Nothing today: AI is switched off on the hosted service. When it arrives, it will see your question, the tables and columns you can access and a few example values from columns not marked sensitive. SQL you ask it to explain is sent as written, and an optional analyst agent also reads rows from query results. The AI and your data page in the documentation lists it feature by feature.",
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
      a: "No. Upload an Excel, CSV, JSON or Parquet file, import a Google Sheet shared by link, or try the sample data, and ask your first question straight away.",
    },
    {
      q: "Where does the data come from?",
      a: "Uploaded files, connected PostgreSQL, MySQL, SQL Server or Amazon Redshift (beta) databases, and the Gold tables your engineers build with Vyuham pipelines, all in one workspace.",
    },
  ],
  close: "Upload a file and ask your first question.",
};

export default function AnalyticsPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
