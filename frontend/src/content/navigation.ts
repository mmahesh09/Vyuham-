import { area } from "@/content/platform";

export type NavFigureKind = "analytics" | "engineering" | "learning" | "saas" | "finance" | "sales" | "operations" | "developers" | "resources" | "company";
/** No `href` means the page doesn't exist yet: the menus list it as coming soon and the footer leaves it out. */
export type NavItem = { name: string; text: string; href?: string; note?: string; figure?: NavFigureKind };
export type NavMenu = { label: string; items: NavItem[]; intro?: { figure: NavFigureKind; text: string } };

/** The site's menus, in order. The navbar and the footer both read them, so the two can't drift. */
export const MENUS: NavMenu[] = [
  {
    label: "Platform",
    items: [
      { name: "Data Analytics", text: area("analytics").summary, href: area("analytics").href, figure: "analytics" },
      { name: "Data Engineering", text: area("data-engineering").summary, href: area("data-engineering").href, figure: "engineering" },
      { name: "Machine Learning", text: "Predict a column, with models tested on rows they never saw.", href: "/#machine-learning", note: "Rolling out", figure: "learning" },
      { name: "Overview", text: "How the services work together on your own data.", href: "/platform" },
      { name: "Security & Governance", text: "Roles, column masking and read-only connections.", href: "/docs/governance-and-roles" },
      { name: "Architecture", text: "What happens between your database and a chart.", href: "/platform#architecture" },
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
    label: "Developers",
    intro: { figure: "developers", text: "Connect your databases, schedule the work and follow every release." },
    items: [
      { name: "Documentation", text: "Guides from first upload to Gold tables and roles.", href: "/docs" },
      { name: "API Reference", text: "Reach your workspace from your own code." },
      { name: "Deployment", text: "Our cloud today, your own server coming soon.", href: "/downloads#server" },
      { name: "Changelog", text: "What changed in each release.", href: "/changelog" },
    ],
  },
  {
    label: "Resources",
    intro: { figure: "resources", text: "See the product at work, then read how the pieces fit." },
    items: [
      { name: "Product Demo", text: "A ready-made workspace. No account needed.", href: "/try" },
      { name: "Customer Stories", text: "How teams put Vyuham to work." },
      { name: "Blog", text: "Guides to data engineering, analytics and AI.", href: "/blog" },
      { name: "Glossary", text: "Data terms in plain words.", href: "/glossary" },
      { name: "Help Center", text: "Answers, step by step.", href: "/help" },
    ],
  },
  {
    label: "Company",
    intro: { figure: "company", text: "Scattered data, drawn into one formation." },
    items: [
      { name: "About", text: "Why Vyuham exists and who it is for.", href: "/about" },
      { name: "Contact", text: "Reach the team.", href: "/support-center#contact" },
      { name: "Security", text: "How your data is protected.", href: "/privacy#security" },
      { name: "Privacy", text: "What is collected, and what never is.", href: "/privacy" },
      { name: "Terms", text: "The agreement for using Vyuham.", href: "/terms" },
    ],
  },
];

/** Pages with their own place in the bar, after the menus. The footer lists them with the platform. */
export const LINKS: { label: string; href: string }[] = [
  { label: "Integrations", href: "/integrations" },
  { label: "Pricing", href: "/pricing" },
];

/** The menu a page belongs to: the longest link that starts its address, so a governance guide is Platform, not Developers. */
export function menuFor(pathname: string) {
  let best = { length: 1, label: "" };
  for (const { label, items } of MENUS)
    for (const { href } of items) {
      const page = href?.split("#")[0] ?? "";
      if (page.length > best.length && (pathname === page || pathname.startsWith(`${page}/`))) best = { length: page.length, label };
    }
  return best.label;
}
