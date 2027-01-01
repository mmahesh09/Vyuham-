import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";
import { openGraph } from "@/lib/site";

const PATH = "/product/agent-studio";
const TITLE = "Agent Studio: AI agents for your data, planned";
const DESCRIPTION =
  "Vyuham Agent Studio is planned. Agents will read your data with your own access, show each step, and ask a person before they change anything.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: openGraph(PATH, TITLE, DESCRIPTION),
};

/* A plan, so every sentence says "will". Parts exist in backend/app/agents, but nobody can run an agent yet. */
const CONTENT: ProductPageContent = {
  path: PATH,
  feature: "agents",
  name: "Agent Studio, for data teams",
  breadcrumb: "Agent Studio",
  headline: "Agents that read first and ask before they act.",
  lead: "Agent Studio is a planned area of Vyuham for creating, testing and watching AI agents that work with your data. It isn't available, and this page describes the design we are building towards.",
  figure: {
    heading: "How an agent will work",
    text: "You give it a goal, such as finding out why last night's pipeline failed. It plans the steps, uses only the tools it was given, and records each one. It will work with the access of the person who started it, never more. When a step would change something, it stops and waits for a person to approve that exact action.",
  },
  featuresTitle: "What is planned",
  features: [
    ["Data Analyst", "Answers a question about your tables, with the queries and charts behind the answer."],
    ["Data Engineering", "Explains how pipelines and refreshes are doing, and where a failed run went wrong."],
    ["Data Quality", "Finds missing, duplicate and unlikely values, and suggests the rule that would catch them."],
    ["Reporting", "Summarises your approved metrics and points to dashboards that already answer the question."],
    ["Read-only by default", "An admin decides which agents may change anything, and a person approves each change before it happens."],
    ["Every step on record", "Each query, tool call and approval will be listed, so you can check how an answer was reached."],
    ["Numbers checked against results", "A number in an answer must match a result from that run. If it doesn't, the answer is marked as not verified."],
  ],
  limits: [
    "There is no agent you can run today, and no date for one.",
    "The check on numbers can show that a figure came from your data. It can't prove that the reasoning around it is right.",
    "Agents will need an AI model. No model is connected to the live site now, and nothing you load is sent to one.",
  ],
  roadmap: ["ai-help", "agents", "llm-choice", "document-search"],
  faq: [
    {
      q: "What is Vyuham Agent Studio?",
      a: "Agent Studio is a planned area of Vyuham for creating, testing and watching AI agents that work with your data. It isn't available yet.",
    },
    {
      q: "Will an agent be able to change my data?",
      a: "Agents will be read-only unless an admin allows a specific change, such as running a published pipeline. Even then, a person has to approve each one. Your source database stays read-only in every case.",
    },
    {
      q: "Will an agent see columns that are hidden from me?",
      a: "No. The design gives an agent the access of the person who started it, so masked and hidden columns stay that way.",
    },
    {
      q: "What can I use until then?",
      a: "Plain-English questions, dashboards that break down what changed, alerts and scheduled pipelines all work today without an AI model.",
    },
  ],
  close: "Start with the parts that work today.",
};

export default function AgentStudioPage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
