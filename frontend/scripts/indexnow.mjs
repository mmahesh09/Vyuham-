// Tells Bing, Yandex and the other IndexNow engines which public pages changed (https://www.indexnow.org). Google doesn't use it.
// Lists by default; add --send to submit. Run it after a deploy is live:
//   npm run indexnow -- --since 2027-01-01 --send     pages whose sitemap date is that day or later
//   npm run indexnow -- /pricing /platform --send     the pages you name
// The ownership file in public/ is meant to be read by anyone. It proves the sender controls the site and opens nothing.
import { readdirSync } from "node:fs";

const SITE = "https://vyuham.online";
const args = process.argv.slice(2);
const since = args.includes("--since") ? args[args.indexOf("--since") + 1] : null;
const named = args.filter((a) => a.startsWith("/"));
if (!named.length && !/^\d{4}-\d{2}-\d{2}$/.test(since ?? "")) throw new Error("Name the pages, or give --since YYYY-MM-DD");

const owner = readdirSync(new URL("../public", import.meta.url)).find((f) => /^[0-9a-f]{32}\.txt$/.test(f))?.slice(0, -4);
if (!owner) throw new Error("public/ has no IndexNow ownership file");

const sitemap = await (await fetch(`${SITE}/sitemap.xml`)).text();
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>\s*(?:<lastmod>([^<]+)<\/lastmod>)?/g)].map(([, url, date]) => ({ url, date }));
const urlList = named.length
  ? named.map((p) => pages.find((x) => new URL(x.url).pathname === p)?.url ?? (() => { throw new Error(`${p} isn't in the live sitemap`); })())
  : pages.filter((p) => p.date && p.date.slice(0, 10) >= since).map((p) => p.url);

console.log(urlList.join("\n") || "Nothing to send.");
if (args.includes("--send") && urlList.length) {
  const live = await fetch(`${SITE}/${owner}.txt`);
  if (!live.ok || (await live.text()).trim() !== owner) throw new Error("The ownership file isn't on the live site yet. Deploy first.");
  const res = await fetch("https://api.indexnow.org/indexnow", {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ host: new URL(SITE).host, key: owner, keyLocation: `${SITE}/${owner}.txt`, urlList }),
  });
  // 200 and 202 mean received. Neither means a page was crawled or indexed.
  console.log(res.ok ? `Received (${res.status}): ${urlList.length} pages` : `Refused (${res.status}): ${await res.text()}`);
  process.exitCode = res.ok ? 0 : 1;
}
