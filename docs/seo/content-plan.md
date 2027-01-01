# Content plan

One page for each question people ask, written once and linked from the others. Before writing a page, check that nothing below already answers it.

## Where each question is answered

| Question | Page |
| --- | --- |
| What is Vyuham? What can it do? Who is it for? | `/docs/overview` |
| What is a unified data platform? | `/blog/what-is-a-unified-data-platform` |
| How does Data Engineering work? | `/product/data-engineering`, then `/docs/pipelines` |
| How does Analytics work? | `/product/analytics`, then `/docs/ask-questions` |
| What is ML Studio? | `/product/ml-studio` (coming soon) |
| What is Agent Studio? | `/product/agent-studio` (planned) |
| Is there an AI Studio? | `/platform`, in the questions. The answer is no |
| Which databases are supported? How is data integrated? | `/integrations`, then `/docs/connect-data` |
| How does it compare with other platforms? | `/blog/kaveri-vs-other-data-engineering-platforms`, `/blog/data-engineering-platforms-compared` |
| How is it built? | `/docs/architecture` |
| Is it secure? | `/docs/security`, `/docs/governance-and-roles` |
| What does it cost? | `/pricing` |
| What does a term mean? | `/glossary` |

## Topics, and what to write next

Write a guide only when the product does the thing, or when the article is useful to someone who never buys.

| Topic | Covered by | Next, in order of value |
| --- | --- | --- |
| Data integration, ETL and ELT | `/docs/connect-data`, `/integrations/*` | "ETL and ELT explained with one orders table" |
| Pipelines and orchestration | `/docs/pipelines` | "Why a pipeline should start when the last one ends" |
| Data quality and observability | `/docs/pipelines` (quality gates) | "Five checks to run before a dashboard refreshes" |
| Governance | `/docs/governance-and-roles` | "Masking a column everywhere, including exports" |
| BI, dashboards, reporting | `/docs/dashboards-and-alerts`, `/solutions/*` | "How to agree one definition of revenue" |
| SQL analytics | `/product/analytics` | "Five SQL questions every shop asks of its orders table" |
| Machine learning, AutoML, MLOps | `/product/ml-studio`, `/glossary` | Wait until ML Studio is live. Then write from a real run |
| AI agents, RAG, LLM applications | `/product/agent-studio`, `/glossary` | Wait until something can be shown working |

One good article every two or three weeks is enough. Don't produce pages in bulk for keywords.

## Shape of an answer page

1. The question, or the topic, as the heading.
2. The answer in the first one or two sentences, complete without the rest of the page.
3. The explanation, then an example with real names and numbers from the sample data.
4. What it can't do.
5. Related questions, and links to the guide that shows how.

## Rules

- Say "coming soon" or "planned" for anything not on the live site. Statuses live in `frontend/src/content/features.ts`.
- No invented customers, reviews, figures or awards. Link the source of any outside number.
- The author is "The Vyuham team" until a real person agrees to be named. Then set `author` in the post, and change its structured data from Organization to Person.
- Change `updated` only when the content changes. The sitemap repeats that date.
- Blog titles use letters, numbers and spaces only. Search titles stay under 51 characters, because " | Vyuham" is added.
- After editing `content/`, run `npm run content:sync`.
