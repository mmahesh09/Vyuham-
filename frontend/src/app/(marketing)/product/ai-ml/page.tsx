import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";
import { area } from "@/content/platform";

const PATH = "/product/ai-ml";
const TITLE = "AI and ML platform for your data: Ask, AI SQL and AI pipeline drafts";
const DESCRIPTION =
  "AI & Machine Learning in Vyuham: plain-English answers checked against your tables, AI help with SQL, pipeline drafts a person approves, and a log of every AI request. ML experiments, RAG and agents are on the roadmap.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product: routers/ask.py, routers/ai.py, routers/pipelines.py and app/ai.py. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "AI & Machine Learning, for everyone who works with data",
  breadcrumb: "AI & Machine Learning",
  headline: "AI that works on your data, and shows its work",
  lead: "Ask a question, get help with SQL, or have a pipeline drafted from your real tables. The AI sees only what the person asking may see, a person approves anything that changes data, and every request is logged.",
  shot: {
    src: "/product/sql.webp",
    width: 2400,
    height: 1532,
    alt: "The SQL Workbench in Vyuham: a query of revenue and orders by region and month, the AI and Format buttons, join suggestions with a 100% match, and the results table.",
    caption: "The SQL Workbench, with AI help a click away.",
  },
  figure: {
    heading: "The AI proposes. Vyuham checks. A person decides.",
    text: "For a question, Claude returns a short plan rather than SQL or numbers, and Vyuham checks every column, filter and date in it against your tables before the query runs. For a pipeline, the AI Data Engineer checks its draft against your tables, and nothing runs until someone approves it.",
  },
  featuresTitle: "What works today",
  features: [
    ["Ask in plain English", "Type “revenue by month” and get a chart with a one-line headline that names the datasets it used. If Claude isn't available, keyword matching answers instead."],
    ["AI SQL", "Write a query from a sentence, or have the AI explain, fix or optimize the one you have. It can also write a Python version of a query."],
    ["AI Data Engineer", "Describe the table you need and get a pipeline drafted from your real tables, checked against them, and waiting for a person's approval."],
    ["Unusual-change detection", "A quality rule learns a table's normal row count, or a daily count, total or average, and flags the latest value when it falls outside that range."],
    ["Governed by default", "The AI sees the datasets and columns the person asking can access. Hidden columns are left out, and masked columns never send values."],
    ["AI activity", "Every AI request is logged with who asked, what kind of request it was, and whether the result was applied, approved or rejected."],
  ],
  limits: [
    "Claude, by Anthropic, is the model behind every AI feature. Choosing another provider isn't possible yet.",
    "Ask answers questions a chart can show: totals, rankings, trends and breakdowns.",
    "There is no model training, experiment tracking or model registry yet.",
  ],
  roadmap: area("ai-ml").roadmap,
  faq: [
    {
      q: "Can the AI make up a number?",
      a: "No. Claude returns a plan, not numbers. Vyuham checks the plan against your tables, runs the query and writes the headline from its result.",
    },
    {
      q: "Can the AI change my data?",
      a: "Not on its own. Connections are read-only, and a pipeline the AI drafts runs only after a person approves it.",
    },
    {
      q: "Can I see what the AI did?",
      a: "Yes. The AI activity page lists the workspace's AI requests: the kind, who made it, when, and the outcome.",
    },
    {
      q: "Is machine learning available?",
      a: "Not yet. Experiments and a model registry on your own MLflow, retrieval over your documents, agents and evaluation are planned. This page will say when each one ships.",
    },
  ],
  close: "Connect a database and ask your first question.",
};

export default function AiMlPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
