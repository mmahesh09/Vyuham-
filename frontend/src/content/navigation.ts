import { area } from "@/content/platform";

export type NavFigureKind = "analytics" | "engineering" | "learning" | "governance" | "saas" | "finance" | "sales" | "operations" | "developers";
/** No `href` means the page doesn't exist yet: the menus list it as coming soon. */
export type NavItem = { name: string; text?: string; href?: string; note?: string; figure?: NavFigureKind };
/** One half of the Ecosystem menu: a destination of its own, the ways into it, and a last link to all of it. */
export type NavGroup = { name: string; text: string; href: string; note?: string; items: NavItem[]; all: { name: string; href: string } };
/** `items` or `groups`. `pages` are addresses that belong to the menu without being listed in it. */
export type NavMenu = { label: string; items?: NavItem[]; groups?: NavGroup[]; intro?: { figure: NavFigureKind; text: string }; pages?: string[] };

/** The navbar's five menus, in order. */
export const MENUS: NavMenu[] = [
  {
    label: "Platform",
    pages: ["/platform"],
    items: [
      { name: "Data Analytics", text: area("analytics").summary, href: area("analytics").href, figure: "analytics" },
      { name: "Data Engineering", text: area("data-engineering").summary, href: area("data-engineering").href, figure: "engineering" },
      { name: "Machine Learning", text: "Predict a column, with models tested on rows they never saw.", href: "/#machine-learning", note: "Rolling out", figure: "learning" },
      { name: "Security & Governance", text: "Roles, column masking and read-only connections.", href: "/docs/governance-and-roles", figure: "governance" },
    ],
  },
  {
    label: "Solutions",
    items: [
      { name: "SaaS Analytics", text: "Recurring revenue, burn and paying customers, month by month.", href: "/solutions#saas", figure: "saas" },
      { name: "Finance Analytics", text: "Where the money goes, by category and by vendor.", href: "/solutions#finance", figure: "finance" },
      { name: "Sales Analytics", text: "Revenue by product, customer and region, and what moved it.", href: "/solutions#sales", figure: "sales" },
      { name: "Operational Analytics", text: "Fresh tables, checked rows and an alert when a figure slips.", href: "/solutions#operations", figure: "operations" },
    ],
  },
  {
    label: "Ecosystem",
    groups: [
      {
        name: "Plugin Store",
        text: "Python packages and extensions that add to what Vyuham can do.",
        href: "/plugin-store",
        note: "Coming soon",
        items: [
          { name: "Data Analytics Libraries", href: "/plugin-store#data-analytics" },
          { name: "Data Engineering Libraries", href: "/plugin-store#data-engineering" },
          { name: "Machine Learning Libraries", href: "/plugin-store#machine-learning" },
          { name: "AI Agent Libraries", href: "/plugin-store#ai-agents" },
          { name: "Package Versions", href: "/plugin-store#versions" },
          { name: "Extension Management", href: "/plugin-store#extensions" },
        ],
        all: { name: "Explore Python Packages", href: "/plugin-store#packages" },
      },
      {
        name: "Integrations",
        text: "The databases, files and tools your data already lives in.",
        href: "/integrations",
        items: [
          { name: "Database Integrations", href: "/integrations?category=database#all" },
          { name: "Data Warehouses", href: "/integrations?category=warehouse#all" },
          { name: "Cloud Storage", href: "/integrations?category=storage#all" },
          { name: "Data Engineering Tools", href: "/integrations?category=engine#all" },
          { name: "AI Model Providers", href: "/integrations#ai-providers" },
          { name: "Developer Tools", href: "/integrations#developer-tools" },
        ],
        all: { name: "View All Integrations", href: "/integrations#all" },
      },
    ],
  },
  {
    label: "Developers",
    intro: { figure: "developers", text: "Connect your databases, schedule the work and build on top." },
    items: [
      { name: "Documentation", text: "Guides from first upload to Gold tables and roles.", href: "/docs" },
      { name: "API Reference", text: "Reach your workspace from your own code." },
      { name: "Python SDK", text: "Vyuham from a script or a notebook." },
      { name: "JavaScript SDK", text: "Vyuham from a web app or a server." },
      { name: "CLI", text: "Vyuham from the command line." },
      { name: "Webhooks", text: "Send an alert to any URL you choose.", href: "/docs/dashboards-and-alerts#set-an-alert" },
      { name: "Deployment", text: "Our cloud today, your own server coming soon.", href: "/downloads#server" },
    ],
  },
  {
    label: "Pricing",
    items: [
      { name: "Pricing Overview", text: "Free during the beta, with the prices planned after it.", href: "/pricing" },
      { name: "Plan Comparison", text: "Every feature and limit, plan by plan.", href: "/pricing#compare" },
      { name: "Enterprise", text: "For larger teams with their own terms.", href: "/pricing#plan-enterprise" },
    ],
  },
];

/** The footer's columns: everything in the bar that has a page, and the company and resource pages that are only here. */
export const FOOTER: { title: string; links: [label: string, href: string][] }[] = [
  {
    title: "Platform",
    links: [
      ["Data Analytics", area("analytics").href],
      ["Data Engineering", area("data-engineering").href],
      ["Machine Learning", "/#machine-learning"],
      ["Overview", "/platform"],
      ["Security & Governance", "/docs/governance-and-roles"],
      ["Architecture", "/platform#architecture"],
      ["Plugin Store", "/plugin-store"],
      ["Integrations", "/integrations"],
      ["Pricing", "/pricing"],
    ],
  },
  {
    title: "Solutions",
    links: [
      ["SaaS Analytics", "/solutions#saas"],
      ["Finance Analytics", "/solutions#finance"],
      ["Sales Analytics", "/solutions#sales"],
      ["Operational Analytics", "/solutions#operations"],
    ],
  },
  {
    title: "Developers",
    links: [
      ["Documentation", "/docs"],
      ["Deployment", "/downloads#server"],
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
    ],
  },
];

/** The menu a page belongs to: the longest link that starts its address, so a governance guide is Platform, not Developers. */
export function menuFor(pathname: string) {
  let best = { length: 1, label: "" };
  for (const { label, items = [], groups = [], pages = [] } of MENUS)
    for (const href of [...pages, ...items.map((i) => i.href), ...groups.map((g) => g.href)]) {
      const page = href?.split(/[?#]/)[0] ?? "";
      if (page.length > best.length && (pathname === page || pathname.startsWith(`${page}/`))) best = { length: page.length, label };
    }
  return best.label;
}
