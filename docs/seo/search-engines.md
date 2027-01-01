# Search engines: verification, submission and monitoring

Nothing here has been submitted. No search engine account exists for this site as far as the code can tell, so every step below needs the owner's sign-in.

## 1. Verify the site

Use the address `https://vyuham.online`.

| Engine | Where | How to verify |
| --- | --- | --- |
| Google Search Console | search.google.com/search-console | Best: a **Domain** property, verified with a DNS TXT record at the domain's registrar. It covers www and http too. Alternative: a **URL prefix** property with the HTML tag. |
| Bing Webmaster Tools | bing.com/webmasters | Easiest: **Import from Google Search Console** after Google is verified. Alternative: the HTML tag. |
| Yandex Webmaster | webmaster.yandex.com | The HTML tag. Only worth doing if you want visitors from Yandex. |

For an HTML tag, copy only the `content` value into Vercel (project `vyuham`, Environment Variables, Production), then redeploy:

| Variable | Tag it creates |
| --- | --- |
| `GOOGLE_SITE_VERIFICATION` | `<meta name="google-site-verification">` |
| `BING_SITE_VERIFICATION` | `<meta name="msvalidate.01">` |
| `YANDEX_SITE_VERIFICATION` | `<meta name="yandex-verification">` |

These codes are public once live. Without a variable, no tag is written. Yahoo and DuckDuckGo have no separate sign-up; both draw on Bing's index.

## 2. Submit the sitemap

Submit `https://vyuham.online/sitemap.xml` in each tool. `robots.txt` already points to it.

Then use URL inspection on `/`, `/platform`, `/product/data-engineering`, `/product/analytics`, `/docs/overview` and `/pricing`, and request indexing for each. Requesting isn't a promise: the engine decides.

## 3. IndexNow (Bing, Yandex and others; not Google)

The ownership file is in `frontend/public/` (32 characters, `.txt`). It is meant to be public. Anyone who copies it could only ask engines to look at pages on this site.

After a deploy is live, from `frontend/`:

```sh
npm run indexnow -- --since 2027-01-01           # lists the pages
npm run indexnow -- --since 2027-01-01 --send    # submits them
npm run indexnow -- /pricing /platform --send    # named pages, which have no date in the sitemap
```

"Received" means the message arrived. It doesn't mean a page was crawled or indexed. Send only pages that changed.

## 4. What to watch

Check weekly for the first two months, then monthly.

| Measure | Where | Reliable? |
| --- | --- | --- |
| Impressions, clicks, CTR, position | Search Console, Performance | Yes, with a delay of two or three days |
| Indexed pages, and why a page isn't | Search Console, Pages | Yes |
| Crawl errors, server errors | Search Console, Pages and Settings > Crawl stats | Yes |
| Speed for real visitors | Search Console, Core Web Vitals | Only once there is enough traffic |
| Showing in Google's AI answers | Search Console, generative AI performance report | Partly. Google is still rolling it out, so it may be missing |
| Citations in Copilot and Bing's AI answers | Bing Webmaster Tools, AI Performance | Partly. Counts citations, not visits |
| Visits from ChatGPT, Perplexity, Copilot | PostHog, referring domain `chatgpt.com`, `perplexity.ai`, `copilot.microsoft.com` | Undercounted. Apps often send no referrer |
| Whether an assistant mentions Vyuham | Ask by hand, see below | A sample only |

**Can't be measured reliably:** how often an assistant mentions Vyuham overall, any "rank" inside an AI answer, and which page an assistant learned something from. Answers change by person, place and day. Treat a tool that sells one exact score as an estimate.

### Monthly check by hand

Ask the same questions in ChatGPT, Perplexity, Copilot and Google, in a private window. Record the date, whether Vyuham appears, which page is cited, and any wrong fact.

1. What is Vyuham?
2. What is Vyuham ML Studio?
3. Which databases does Vyuham support?
4. Is Vyuham free?
5. What is a unified data platform for a small team?
6. Alternatives to Databricks for a small team

"Vyuham" is also a common word and a name used by others, so check that an answer is about this product. When a fact is wrong, correct the page it should come from. The one-line description is `DEFINITION` in `frontend/src/content/platform.ts`.

| Date | Assistant | Question | Mentioned? | Page cited | Wrong facts |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

## 5. Brand profiles

Only LinkedIn is confirmed as Vyuham's, and it is the only profile linked from the site's structured data.

| Platform | State | Next step for the owner |
| --- | --- | --- |
| LinkedIn | Exists: linkedin.com/company/vyuhamai | Use the description below and the website address |
| GitHub | Code sits in a personal account | Decide whether to open an organisation. Don't link the current repository as a brand profile |
| YouTube | None confirmed | Create only if there is a video to post; the 55-second demo is ready |
| Product Hunt | None confirmed | Wait until sign-up works for new visitors |
| Directories (G2, Capterra, AlternativeTo) | None confirmed | List as a beta. Don't ask for reviews from people who haven't used it |
| Communities (r/dataengineering, dbt Slack, Hacker News) | None | Answer questions, and say you build Vyuham |

Use the same four facts everywhere:

- **Name:** Vyuham
- **Website:** https://vyuham.online
- **Logo:** the three-piece orange mark (`frontend/src/app/icon.svg`)
- **Description:** Vyuham is a unified enterprise data and AI platform: data engineering and analytics in one workspace, on data from your own databases.

When a new profile exists, add its address to `sameAs` in `frontend/src/components/marketing/json-ld.tsx`.
