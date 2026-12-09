// Copies the website's docs and blog (content/**/*.mdx) into backend/app/site_content.json as plain text,
// so the "Ask Vyuham" enquiry agent answers from what the site says. The backend can't read frontend/
// on Render (it ships the backend folder only). Run after editing content: npm run content:sync.
// A backend test fails if a page changed and the bundle wasn't rebuilt.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";

const here = dirname(fileURLToPath(import.meta.url));
const contentDir = resolve(here, "../content");
const target = resolve(here, "../../backend/app/site_content.json");

/** MDX to readable text: drop imports and JSX tags (keeping their text and title attributes), keep the markdown. */
function toText(body) {
  return body
    .replace(/^(import|export)\s.*$/gm, "")
    .replace(/<([A-Z][\w.]*)\b[^>]*?\btitle="([^"]*)"[^>]*>/g, "\n$2:\n")
    .replace(/<\/?[A-Za-z][\w.]*\b[^>]*\/?>/g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const pages = [];
for (const kind of ["docs", "blog"]) {
  for (const file of readdirSync(resolve(contentDir, kind)).filter((f) => f.endsWith(".mdx")).sort()) {
    const raw = readFileSync(resolve(contentDir, kind, file), "utf8");
    const { data, content } = matter(raw);
    const slug = file.replace(/\.mdx$/, "");
    pages.push({
      id: `${kind}/${slug}`,
      title: String(data.title ?? slug),
      url: `/${kind}/${slug}`,
      sha256: createHash("sha256").update(raw.replace(/\r\n/g, "\n")).digest("hex"),
      text: toText(content),
    });
  }
}

writeFileSync(target, JSON.stringify({ pages }, null, 2) + "\n");
const chars = pages.reduce((n, p) => n + p.text.length, 0);
console.log(`site content: ${pages.length} pages (${chars} characters) written to backend/app/site_content.json`);
