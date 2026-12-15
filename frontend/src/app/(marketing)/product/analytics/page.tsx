import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";

const PATH = "/product/analytics";
const TITLE = "Ask your data in plain English: answers checked against your tables";
const DESCRIPTION =
  "Ask a question and get a chart with a one-line headline and the datasets it came from. Claude plans the answer and Vyuham checks every column, filter and date before the query runs. Dashboards with forecasts and a Why panel, metrics, alerts and share links.";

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
  lead: "Type a question and get the chart with a one-line headline. Claude plans it, Vyuham checks it against your tables, and the answer names the datasets it used. Then put it on a dashboard everyone reads.",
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
    ["Ask in plain English", "Press ⌘K and type “revenue by month”. Claude turns the question into a short plan, Vyuham checks every column, filter and date in it, and the answer cites the datasets it read. Every number comes from a query you can open."],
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
  faq: [
    {
      q: "Can the AI make up a number?",
      a: "No. Claude returns a short plan, not SQL and not numbers. Vyuham checks every column, filter and date in the plan against your tables, runs the query and writes the headline from its result. If Claude isn't available, keyword matching answers instead.",
    },
    {
      q: "What does the AI see?",
      a: "The datasets and columns you can access, with a few example values from columns that aren't masked. Hidden columns are left out, and masked columns never send values.",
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
      a: "Uploaded files, connected PostgreSQL, MySQL, SQL Server or Amazon Redshift databases, and the Gold tables your engineers build in Kaveri, all in one workspace.",
    },
  ],
  other: { href: "/product/data-engineering", text: "See how engineers build the tables behind the answers" },
  close: "Upload a file and ask your first question.",
};

export default function AnalyticsPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
