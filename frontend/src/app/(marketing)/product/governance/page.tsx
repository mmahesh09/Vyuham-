import type { Metadata } from "next";

import { ProductPage, type ProductPageContent } from "@/components/marketing/product-page";
import { area } from "@/content/platform";

const PATH = "/product/governance";
const TITLE = "Data governance and security: roles, column masking and audit logs";
const DESCRIPTION =
  "Governance & Security in Vyuham: four roles, dataset and column access, masking that holds in queries, exports, share links and AI requests, a sensitive-data scan, an audit log, and isolated workspaces.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: PATH },
  openGraph: { type: "website", url: PATH, title: TITLE, description: DESCRIPTION },
};

/* Every statement here matches the product: routers/governance.py, app/governance.py, app/audit.py and app/permissions.py. */
const CONTENT: ProductPageContent = {
  path: PATH,
  name: "Governance & Security, for owners and admins",
  breadcrumb: "Governance & Security",
  headline: "Decide who sees what, once",
  lead: "Find sensitive columns, set what each role sees, and the rule holds in every query, preview, export, dashboard, share link and AI request. Every action is in the audit log.",
  shot: {
    src: "/product/governance.webp",
    width: 2400,
    height: 692,
    alt: "Governance in Vyuham: the scanner found email and phone columns in orders, labelled Confidential, with viewers and shared links seeing partial values.",
    caption: "The scanner stores how many sampled values matched, never the values.",
  },
  figure: {
    heading: "Rules live in the query engine",
    text: "Masking and access rules are applied inside the query engine, before any row leaves it. That is why a rule set once holds everywhere: in answers, dashboards, exports, shared links and the metadata the AI sees.",
  },
  featuresTitle: "What works today",
  features: [
    ["Four roles", "Owner, admin, data engineer and viewer, each with its own permissions. Owners always see full values."],
    ["Dataset and column access", "For each role, and for shared links, set a dataset or a column to hidden, masked or readable."],
    ["Masking everywhere", "A masked column stays masked in queries, previews, exports, dashboards, share links and AI requests."],
    ["Sensitive-data scan", "Find columns such as emails and phone numbers. The scan stores counts, never the values, and suggests masking policies."],
    ["Audit log", "Actions and queries are recorded with who did them and when."],
    ["Sign-in security", "An organization can require two-factor sign-in for owners and admins, and everyone can see their recent sign-ins."],
    ["Isolated workspaces", "Each workspace's data, people and settings are kept apart from every other workspace."],
  ],
  limits: [
    "Access is set per dataset and column. Filtering rows per person or group isn't supported yet.",
    "The AI follows the same access rules, but there are no separate AI-only policies yet.",
  ],
  roadmap: area("governance").roadmap,
  faq: [
    {
      q: "What does the AI see of a masked column?",
      a: "Its name, but never its values. Hidden columns are left out entirely.",
    },
    {
      q: "Does a share link respect masking?",
      a: "Yes. Shared links have their own access setting, masked columns stay masked for anyone who opens one, and you can turn a link off at any time.",
    },
    {
      q: "Does Vyuham write to my databases?",
      a: "No. Connections are read-only.",
    },
  ],
  close: "Scan your data for sensitive columns today.",
};

export default function GovernancePage() {
  return <ProductPage c={CONTENT} description={DESCRIPTION} />;
}
