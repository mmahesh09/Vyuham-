import { DATABASES_AND } from "@/content/databases";
import { getAllPosts } from "@/lib/blog";
import { getAllDocs } from "@/lib/docs";
import { FEATURES, FEATURE_STATUS_LABEL } from "@/content/features";
import { AI_ML, AREAS, DEFINITION } from "@/content/platform";
import { SOLUTIONS, solutionHref } from "@/content/solutions";
import { SITE_NAME, SITE_URL, WAITLIST_OPEN } from "@/lib/site";

export const dynamic = "force-static";

/**
 * /llms.txt (llmstxt.org): a plain-text map of the site for AI assistants and search tools.
 * Built from the same sources as the sitemap, so links never go stale.
 */
export async function GET() {
  const posts = (await getAllPosts()).filter((p) => !p.draft);
  const docs = await getAllDocs();
  const u = (path: string) => `${SITE_URL}${path}`;

  const body = `# ${SITE_NAME}

> ${DEFINITION} You can also upload files. Vyuham copies the tables you choose, never writes to the source, and runs questions, dashboards and pipelines on the copy. Free during the beta.

Official website: ${SITE_URL}

Key facts:
- File uploads: CSV, Excel (.xlsx), JSON and Parquet, up to 10 MB per file during the beta.
- Database connections: ${DATABASES_AND}, read-only. Azure SQL Database connects as SQL Server. Vyuham never writes to a connected database.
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
${AI_ML.flatMap((a) => (a.page ? [`- [${a.page.name}](${u(a.page.href)}) (${FEATURE_STATUS_LABEL[FEATURES[a.feature].status].toLowerCase()}): ${a.text}`] : [])).join("\n")}
${SOLUTIONS.map((s) => `- [${s.name}](${u(solutionHref(s))}): ${s.description}`).join("\n")}
- [Developers](${u("/developers")}): refresh hooks, alert webhooks, and the developer tools that are planned
- [Integrations](${u("/integrations")}): PostgreSQL, MySQL, SQL Server, Amazon Redshift (in testing) and file uploads, with a page for each database
- [Plugin Store](${u("/plugin-store")}): Python packages and extensions, coming soon to the hosted service${WAITLIST_OPEN ? `\n- [Waitlist](${u("/waitlist")}): early access to AI Studio, Agent Studio and machine learning, which are not open yet` : ""}

## Documentation
${docs.map((d) => `- [${d.title}](${u(`/docs/${d.slug}`)}): ${d.description}`).join("\n")}
- [Full text of the documentation](${u("/llms-full.txt")}): every guide above in one plain-text file

## Help
- [Glossary](${u("/glossary")}): data engineering, data analytics and machine learning terms in plain words
- [Support center](${u("/support-center")}): help topics and how to reach support
- [Help center](${u("/help")}): how-to articles
- [System status](${u("/status")}): current status of the service

## Blog
${posts.map((p) => `- [${p.title}](${u(`/blog/${p.slug}`)}): ${p.description}`).join("\n")}

## Optional
- [Privacy policy](${u("/privacy")})
- [Cookie policy](${u("/cookie-policy")})
- [Terms of service](${u("/terms")})
- [Blog RSS feed](${u("/blog/rss.xml")})
`;

  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
