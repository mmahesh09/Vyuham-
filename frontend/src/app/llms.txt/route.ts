import { getAllPosts } from "@/lib/blog";
import { FEATURES, FEATURE_STATUS_LABEL } from "@/content/features";
import { AREAS } from "@/content/platform";
import { SOLUTIONS, solutionHref } from "@/content/solutions";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

/**
 * /llms.txt (llmstxt.org): a plain-text map of the site for AI assistants and search tools.
 * Built from the same sources as the sitemap, so links never go stale.
 */
export async function GET() {
  const posts = (await getAllPosts()).filter((p) => !p.draft);
  const u = (path: string) => `${SITE_URL}${path}`;

  const body = `# ${SITE_NAME}

> ${SITE_NAME} is a unified enterprise data and AI platform: data engineering, analytics and BI, workflow automation, and governance and security in one workspace. You connect your own databases read-only or upload files, and Vyuham runs in its own cloud. Plain-English questions are read by fixed rules and checked against your tables. See "Not available yet" below for AI help, machine learning and self-hosting. It is free during the beta.

Key facts:
- File uploads: CSV, Excel (.xlsx), JSON and Parquet, up to 10 MB per file during the beta.
- Database connections: PostgreSQL, MySQL (and MariaDB), SQL Server (and Azure SQL Database) and Amazon Redshift (beta), read-only. Vyuham never writes to a connected database.
- Analytics: plain-English questions, dashboards, a SQL Workbench, metrics, alerts and scheduled reports.
- Data engineering: pipelines of SQL steps, dynamic tables that refresh on a schedule, data quality rules and lineage.
- Governance: roles per workspace, column masking and hidden columns, enforced inside the query engine.
- Automation: pipeline schedules, cron and run-after triggers, alerts by app, email or webhook, scheduled digests, reports and SQL, and refresh hooks for Airflow, Airbyte or cron.
- Operations: pipeline run history with per-step logs, and workload reports.

## Not available yet
${Object.values(FEATURES).filter((f) => f.status === "coming_soon" || f.status === "planned").map((f) => `- ${f.name}: ${FEATURE_STATUS_LABEL[f.status].toLowerCase()}`).join("\n")}

## Product
- [Home](${u("/")}): what Vyuham does and who it is for
- [Pricing](${u("/pricing")}): what the free beta includes, planned prices and a feature comparison
- [Try with sample data](${u("/try")}): ask questions about a sample dataset without signing up
- [About](${u("/about")}): why it exists and what it doesn't do yet
- [Platform](${u("/platform")}): data engineering and analytics, with what is available now and what is planned
${AREAS.map((a) => `- [${a.name}](${u(a.href)}): ${a.summary}`).join("\n")}
${SOLUTIONS.map((s) => `- [${s.name}](${u(solutionHref(s))}): ${s.description}`).join("\n")}
- [Developers](${u("/developers")}): refresh hooks, alert webhooks, and the developer tools that are planned
- [Integrations](${u("/integrations")}): PostgreSQL, MySQL, SQL Server, Amazon Redshift (beta) and file uploads, with a page for each database
- [Plugin Store](${u("/plugin-store")}): Python packages and extensions, coming soon to the hosted service

## Help
- [Glossary](${u("/glossary")}): data engineering, data analytics and machine learning terms in plain words
- [Support center](${u("/support-center")}): help topics and how to reach support
- [Help center](${u("/help")}): how-to articles
- [System status](${u("/status")}): current status of the service

## Blog
${posts.map((p) => `- [${p.title}](${u(`/blog/${p.slug}`)}): ${p.description}`).join("\n")}

## Optional
- [Privacy policy](${u("/privacy")})
- [Cookie policy](${u("/cookies")})
- [Terms of service](${u("/terms")})
- [Blog RSS feed](${u("/blog/rss.xml")})
`;

  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
