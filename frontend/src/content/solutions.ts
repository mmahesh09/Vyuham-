import type { NavFigureKind } from "@/content/navigation";

/**
 * The four Solutions pages. Charts and columns are the real templates' (backend/app/templates.py); operations has no
 * template and says so. Every question was run through the rules behind Ask
 * (backend/app/ask.py) on columns like these. Try a new one there first: "Tickets by day" added up hours, for example.
 */
export type SolutionId = Extract<NavFigureKind, "saas" | "finance" | "sales" | "operations">;
export type Solution = {
  /** Also the section's anchor on /solutions. */
  id: SolutionId;
  slug: string;
  name: string;
  metaTitle: string;
  description: string;
  headline: string;
  audience: string;
  /** For the overview page. */
  summary: string;
  listed: string;
  shows: string[];
  problem: { title: string; text: string };
  example: { title: string; text: string };
  data: { text: string; fields: [name: string, what: string, need: "Required" | "Optional"][] };
  questions: string[];
  metrics: [name: string, how: string][];
  help: { title: string; steps: [title: string, text: string][] };
  limit: string;
  more: { href: string; label: string };
  close: string;
};

export const SOLUTIONS: Solution[] = [
  {
    id: "saas",
    slug: "saas-analytics",
    name: "SaaS Analytics",
    metaTitle: "SaaS analytics: MRR, burn and paying customers from your billing export",
    description: "Put recurring revenue, spend and paying customers on one dashboard, built from your own billing export with the Startup metrics template.",
    headline: "Recurring revenue and burn, on one page",
    audience: "For founders and finance leads at subscription companies who rebuild the same investor numbers every month.",
    summary: "Map your billing export to the Startup metrics template once. Recurring revenue, burn and paying customers then stay on one page.",
    listed: "In the Startup metrics template",
    shows: ["MRR growth", "Burn per month", "Customers per month", "Revenue by plan"],
    problem: {
      title: "Revenue is in billing. Spend is in a spreadsheet.",
      text: "The two only meet when someone pastes them together before a board meeting. By then the month is over, and nobody remembers which export the numbers came from.",
    },
    example: {
      title: "Six months at a small SaaS company",
      text: "Revenue closes in on spend. The space between the lines is what the company burned that month.",
    },
    data: {
      text: "One table with a row for each payment or each month. A CSV from your billing tool is enough, or a table in your own database.",
      fields: [
        ["Month or date", "When the payment counts", "Required"],
        ["Revenue / MRR", "The recurring amount", "Required"],
        ["Expenses / burn", "What you spent", "Optional"],
        ["Customer", "Who paid", "Optional"],
        ["Plan", "The plan or tier they are on", "Optional"],
      ],
    },
    questions: ["Revenue by plan last quarter", "Revenue by month this year", "Top 10 customers by revenue", "Expenses by month"],
    metrics: [
      ["MRR", "Recurring revenue, added up for the month"],
      ["MRR growth", "This month’s MRR against last month’s"],
      ["Net burn", "Spend minus revenue"],
      ["Paying customers", "Different customers with a payment in the month"],
      ["Revenue per customer", "MRR divided by paying customers"],
    ],
    help: {
      title: "From a billing export to a page you can send",
      steps: [
        ["Map the columns once", "The template suggests which of your columns is the date, the revenue and the plan. You confirm."],
        ["Agree on what MRR means", "Save the definition in the metrics catalog. It has versions and an approval step, so every chart uses the same sum."],
        ["See where the line is heading", "Turn on a forecast for the MRR chart. It shows a range and how far off it was on past months."],
        ["Send it to investors", "Share a read-only link, or schedule a PDF for the first of the month."],
      ],
    },
    limit: "Vyuham doesn’t connect to Stripe or other billing tools directly. It also has no built-in churn or cohort report: you can write those in the SQL Workbench and put the result on the dashboard.",
    more: { href: "/docs/dashboards-and-alerts", label: "Read the dashboard guide" },
    close: "Bring one billing export and see your MRR.",
  },
  {
    id: "finance",
    slug: "finance-analytics",
    name: "Finance Analytics",
    metaTitle: "Finance analytics: spend by category and vendor, from your own ledger",
    description: "See spend by category, vendor and month from your expense ledger, agree each definition once, and send the figures on a schedule.",
    headline: "Know which vendor moved the month",
    audience: "For finance teams and controllers who explain spend to people who didn’t approve it.",
    summary: "See spending by category and vendor, agree each definition in the metrics catalog, and send the month’s figures on a schedule.",
    listed: "In the Expenses template",
    shows: ["Spend by category", "Spend over time", "Top vendors", "Category share"],
    problem: {
      title: "The total is easy. The reason takes a day.",
      text: "Spend is up, and the answer is somewhere in a ledger with a few hundred lines. Someone filters, sorts and copies until the vendor turns up, then does it again next month.",
    },
    example: {
      title: "December, down to the invoice",
      text: "Pick a category to see the invoices behind its bar. The bars and the ledger are the same rows.",
    },
    data: {
      text: "Your expense ledger, one row for each payment. Most accounting tools export it as Excel or CSV.",
      fields: [
        ["Date", "When it was paid", "Required"],
        ["Amount", "What was paid", "Required"],
        ["Category", "Software, travel, rent and so on", "Required"],
        ["Vendor", "Who was paid", "Optional"],
      ],
    },
    questions: ["Top 10 vendors by amount", "Amount by category this quarter", "Amount by month this year", "Average amount by vendor"],
    metrics: [
      ["Total spend", "Every payment in the period, added up"],
      ["Spend by category", "The total, split by category"],
      ["Change on last month", "This month’s spend against the month before"],
      ["Average expense", "Total spend divided by the number of payments"],
      ["Active vendors", "Different vendors paid in the period"],
    ],
    help: {
      title: "Month end, with fewer questions",
      steps: [
        ["Hold back the bad rows", "A quality check stops a payment with no category or a negative amount before it reaches the dashboard."],
        ["Open Why on the chart", "It compares two periods and lists the categories and vendors that made the difference."],
        ["Mask what isn’t for everyone", "Hide a column such as payee bank details by role. It stays hidden in exports and share links too."],
        ["Send it on a date", "PDF, Excel or CSV goes to your list of people every month."],
      ],
    },
    limit: "Vyuham reads and explains spend. It doesn’t post journal entries, match invoices or replace your accounting system.",
    more: { href: "/docs/governance-and-roles", label: "Read about roles and masking" },
    close: "Upload last month’s ledger and find the vendor.",
  },
  {
    id: "sales",
    slug: "sales-analytics",
    name: "Sales Analytics",
    metaTitle: "Sales analytics: revenue by product, customer and region, and what moved it",
    description: "Follow revenue by product, customer and region from your own orders, then see which of them moved the month. Try it on sample orders without an account.",
    headline: "See what moved revenue this month",
    audience: "For sales leads and shop owners who want the reason behind the number.",
    summary: "Follow revenue by product, customer and region. When a month moves, open Why on the chart to see which part of the business moved it.",
    listed: "In the Sales template",
    shows: ["Revenue over time", "Revenue by product", "Top customers", "Revenue by region"],
    problem: {
      title: "Revenue rose. Nobody can say why.",
      text: "It could be a product, a region or one large customer. Checking each one means another export and another pivot table, so most teams settle for a guess.",
    },
    example: {
      title: "Pick a month and see what moved it",
      text: "These are the 5,475 orders in our sample shop. The sums are the ones the Why panel does in the app.",
    },
    data: {
      text: "Your orders, one row for each sale. Connect the shop’s database read-only, or upload an export.",
      fields: [
        ["Order date", "When the sale happened", "Required"],
        ["Sale amount", "What it was worth", "Required"],
        ["Product", "What was sold", "Optional"],
        ["Customer", "Who bought it", "Optional"],
        ["Region or channel", "Where it came from", "Optional"],
      ],
    },
    questions: ["Revenue by region this year", "Top 10 customers by revenue", "Orders by month", "Average revenue by channel"],
    metrics: [
      ["Revenue", "Sale amounts, added up"],
      ["Orders", "The number of sales"],
      ["Average order", "Revenue divided by orders"],
      ["Customers", "Different customers who bought"],
      ["Revenue by region", "The total, split by region or channel"],
    ],
    help: {
      title: "From the orders table to the Monday meeting",
      steps: [
        ["Keep it current", "A sync every hour or day brings over the new orders from your database, not the whole table."],
        ["Start from the template", "Map five columns and get the dashboard above, with filters for region and product."],
        ["Ask the follow-up", "Type the next question in plain English. The answer shows the rows it used."],
        ["Hear about a drop", "Set an alert, such as revenue over the last 7 days falling by 20%."],
      ],
    },
    limit: "Vyuham doesn’t connect to Shopify, Salesforce or HubSpot directly. Bring an export or the database behind them. It isn’t a CRM and doesn’t track deals or pipeline stages.",
    more: { href: "/try", label: "Try the sample orders" },
    close: "Bring your own orders and pick a month.",
  },
  {
    id: "operations",
    slug: "operational-analytics",
    name: "Operational Analytics",
    metaTitle: "Operational analytics: scheduled refreshes, quality checks and alerts",
    description: "Refresh your operations tables on a schedule, stop rows that fail a check, and get an alert when a figure leaves its usual range.",
    headline: "Find out on the day it slips",
    audience: "For operations and support leads who watch the same few figures every morning.",
    summary: "Start from your own tables. Refresh them on a schedule, hold back rows that fail a check, and hear about it when a figure leaves its usual range.",
    listed: "Built on your own tables",
    shows: ["Scheduled refreshes", "Quality checks on every run", "Unusual points flagged", "Alerts by email or webhook"],
    problem: {
      title: "The weekly report finds last week’s problem.",
      text: "Late deliveries climb on a Tuesday and show up in Friday’s report. Watching the figure by hand works until the person who watches it takes a day off.",
    },
    example: {
      title: "Two weeks of deliveries, and one bad Thursday",
      text: "The alert rule is simple: tell the team when more than 8% of a day’s deliveries are late.",
    },
    data: {
      text: "Any table with a date and something to count. There is no ready-made operations template, so you choose the columns yourself.",
      fields: [
        ["Date or time", "When it happened, such as the delivery date", "Required"],
        ["Something to measure", "A count, a duration or an amount", "Required"],
        ["Status", "Late, open, failed and so on", "Optional"],
        ["Team, site or route", "What you compare", "Optional"],
      ],
    },
    questions: ["Orders by status this week", "Orders by route this month", "Average delivery hours by site", "Orders by day this month"],
    metrics: [
      ["Late rate", "Late deliveries divided by all deliveries"],
      ["Daily volume", "Orders, tickets or jobs a day"],
      ["Average time", "Hours from start to finish"],
      ["Backlog", "Items still open"],
      ["Rows held back", "Rows that failed a quality check"],
    ],
    help: {
      title: "What happens each night",
      steps: [
        ["Refresh", "A sync brings over the rows that changed, every hour or every day."],
        ["Check", "Rules look for missing dates, repeated IDs and values out of range. If a check fails, the run stops."],
        ["Publish", "Only checked rows reach the table people read. After a failed run, dashboards keep the last good data."],
        ["Alert", "When a figure crosses your line, the team hears in the app, by email or on a webhook."],
      ],
    },
    limit: "Refreshes run hourly at most, so this suits daily and hourly decisions. It isn’t live monitoring for machines or servers.",
    more: { href: "/docs/pipelines", label: "Read the pipeline guide" },
    close: "Connect one table and set the first alert.",
  },
];

export const solutionBySlug = (slug: string) => SOLUTIONS.find((s) => s.slug === slug);
export const solutionHref = (s: Pick<Solution, "slug">) => `/solutions/${s.slug}`;
