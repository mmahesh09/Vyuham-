import { DEFINITION } from "@/content/platform";
import { getAllDocs, getDoc } from "@/lib/docs";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

/** A guide's Markdown without its page components: a figure becomes its description, a callout keeps its text. */
const plain = (body: string) =>
  body
    .replace(/<Figure\b[^>]*?\balt="([^"]*)"[^>]*\/>/g, "($1)")
    .replace(/<Callout\b[^>]*?\btitle="([^"]*)"[^>]*>/g, "$1:")
    .replace(/<\/?(?:Callout|Figure)\b[^>]*>/g, "")
    .replace(/\]\(\//g, `](${SITE_URL}/`)
    .trim();

/** /llms-full.txt: every product guide in one plain-text file, for tools that read a whole site at once. */
export async function GET() {
  const docs = await getAllDocs();
  const pages = await Promise.all(
    docs.map(async (d) => `# ${d.title}\n\nSource: ${SITE_URL}/docs/${d.slug}\nLast updated: ${d.updated}\n\n${plain((await getDoc(d.slug))!.doc.body)}`),
  );
  const body = `# ${SITE_NAME} documentation\n\n> ${DEFINITION}\n\nA shorter map of the site is at ${SITE_URL}/llms.txt\n\n---\n\n${pages.join("\n\n---\n\n")}\n`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
