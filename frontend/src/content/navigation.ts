import { READY } from "@/content/databases";
import { type FeatureId } from "@/content/features";
import { area } from "@/content/platform";
import { WAITLIST_OPEN } from "@/lib/site";

export type NavFigureKind =
  | "platform" | "analytics" | "engineering" | "learning" | "governance"
  | "saas" | "finance" | "sales" | "operations"
  | "databases" | "warehouses" | "storage" | "models" | "developers"
  | "guide" | "api" | "webhooks" | "changelog";
/** `feature` marks a page whose feature isn't available yet: the menus show its status from src/content/features.ts. */
export type NavItem = { name: string; text: string; href: string; figure: NavFigureKind; feature?: FeatureId };
/** A menu of `items` with a last link to `all` of them, or with an `href` of its own a plain link. `pages` are addresses that belong to it without being listed. */
export type NavMenu = { label: string; href?: string; items?: NavItem[]; all?: { name: string; href: string }; pages?: string[] };

/** The navbar's five entries, in order. The integrations named here are the ones in src/content/integrations-directory.ts. */
export const MENUS: NavMenu[] = [
  {
    label: "Platform",
    items: [
      { name: "Platform Overview", text: "How the parts fit together, and what is still to come.", href: "/platform", figure: "platform" },
      { name: "Data Analytics", text: "Plain-English questions, dashboards, metrics and reports.", href: area("analytics").href, figure: "analytics" },
      { name: "Data Engineering", text: "Database sync, pipelines, quality checks and SQL.", href: area("data-engineering").href, figure: "engineering" },
      { name: "AI & Machine Learning", text: "SQL help, drafted pipelines and predictions.", href: "/platform#ai-ml", figure: "learning", feature: "machine-learning" },
      { name: "Security & Governance", text: "Roles, column masking and an audit log.", href: "/docs/governance-and-roles", figure: "governance" },
    ],
  },
  {
    label: "Solutions",
    pages: ["/solutions"],
    items: [
      { name: "SaaS Analytics", text: "Recurring revenue, burn and paying customers, month by month.", href: "/solutions/saas-analytics", figure: "saas" },
      { name: "Finance Analytics", text: "Where the money goes, by category and by vendor.", href: "/solutions/finance-analytics", figure: "finance" },
      { name: "Sales Analytics", text: "Revenue by product, customer and region, and what moved it.", href: "/solutions/sales-analytics", figure: "sales" },
      { name: "Operational Analytics", text: "Fresh tables, checked rows and an alert when a figure slips.", href: "/solutions/operational-analytics", figure: "operations" },
    ],
  },
  {
    label: "Integrations",
    pages: ["/integrations"],
    items: [
      { name: "Databases", text: `${READY.join(", ")} and Azure SQL.`, href: "/integrations?category=database#all", figure: "databases" },
      { name: "Data Warehouses", text: "Amazon Redshift, in testing.", href: "/integrations?category=warehouse#all", figure: "warehouses" },
      { name: "Cloud Storage", text: "Google Sheets and files shared by link.", href: "/integrations?category=storage#all", figure: "storage" },
      { name: "AI Model Providers", text: "Claude, made by Anthropic.", href: "/integrations?category=ai#all", figure: "models", feature: "ai-help" },
      { name: "Developer Tools", text: "Alert webhooks and refresh hooks.", href: "/integrations?category=developer#all", figure: "developers" },
    ],
    all: { name: "View all integrations", href: "/integrations" },
  },
  {
    label: "Developers",
    pages: ["/developers", "/docs"],
    items: [
      { name: "Documentation", text: "Guides from first upload to Gold tables and roles.", href: "/docs", figure: "guide" },
      { name: "API Reference", text: "Refresh your datasets with one call from your own jobs.", href: "/docs/api-reference", figure: "api" },
      { name: "Webhooks", text: "Send an alert to any URL you choose.", href: "/docs/webhooks", figure: "webhooks" },
      { name: "Changelog", text: "What changed in each release.", href: "/changelog", figure: "changelog" },
    ],
    all: { name: "All developer resources", href: "/developers" },
  },
  { label: "Pricing", href: "/pricing" },
];

/** The footer's columns: everything in the bar that has a page, and the company and resource pages that are only here. */
export type FooterLink = [label: string, href: string, feature?: FeatureId];
export const FOOTER: { title: string; links: FooterLink[] }[] = [
  {
    title: "Platform",
    links: [
      ["Data Analytics", area("analytics").href],
      ["Data Engineering", area("data-engineering").href],
      ["AI & Machine Learning", "/platform#ai-ml", "machine-learning"],
      ["Overview", "/platform"],
      ["Security & Governance", "/docs/governance-and-roles"],
      ["Architecture", "/platform#architecture"],
      ["Plugin Store", "/plugin-store", "plugin-store"],
      ["Integrations", "/integrations"],
      ["Pricing", "/pricing"],
    ],
  },
  {
    title: "Solutions",
    links: [
      ["SaaS Analytics", "/solutions/saas-analytics"],
      ["Finance Analytics", "/solutions/finance-analytics"],
      ["Sales Analytics", "/solutions/sales-analytics"],
      ["Operational Analytics", "/solutions/operational-analytics"],
    ],
  },
  {
    title: "Developers",
    links: [
      ["Developer Overview", "/developers"],
      ["Documentation", "/docs"],
      ["API Reference", "/docs/api-reference"],
      ["Webhooks", "/docs/webhooks"],
      ["Deployment", "/downloads#server", "self-hosting"],
      ["Changelog", "/changelog"],
      ["System Status", "/status"],
    ],
  },
  {
    title: "Resources",
    links: [
      ["Product Demo", "/try"],
      ["Blog", "/blog"],
      ["Tutorials", "/docs/quickstart"],
      ["Glossary", "/glossary"],
      ["Help Center", "/help"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About", "/about"],
      ["Contact", "/support-center#contact"],
      ["Security", "/privacy#security"],
      ["Our story", "/story"],
      ...(WAITLIST_OPEN ? [["Join the waitlist", "/waitlist?from=footer"] satisfies FooterLink] : []),
    ],
  },
];

/** The menu a page belongs to: the longest link that starts its address, so a governance guide is Platform, not Developers. */
export function menuFor(pathname: string) {
  let best = { length: 1, label: "" };
  for (const { label, href: own, items = [], pages = [] } of MENUS)
    for (const href of [own, ...pages, ...items.map((i) => i.href)]) {
      const page = href?.split(/[?#]/)[0] ?? "";
      if (page.length > best.length && (pathname === page || pathname.startsWith(`${page}/`))) best = { length: page.length, label };
    }
  return best.label;
}
