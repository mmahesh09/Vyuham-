# Marketing content refresh and new app screenshots (plan, 2026-12-11)

Goal: the marketing site describes what Vyuham does today, and every product image is a real capture of the app.

Diagnosis (copywriting skill): **B, real voice present.** The site already argues "one copy of your data, two teams"
(Kaveri for engineering, Vyuham for analytics) in a plain, sentence-case voice with no invented numbers. Keep that
argument and vocabulary. Rewrite only what is out of date or vague, and add the features that shipped since 2026-12-06.

## 1. What shipped that the site doesn't say yet

From commits since 2026-12-06 and the app routes:

| Feature | Commit | Site today |
|---|---|---|
| Ask: Claude reads the question, answer checked against the data, cited sources, ⌘K launcher | 76714e8, f6d5ac0 | Ask described as plain-English answers only |
| Forecasts and unusual-point flags on line charts | 2453a3a | missing |
| Lineage: workspace-wide graph of datasets and dashboards | 6fc9a5f | missing |
| Dataset versions | cdd7872 | missing |
| Pipelines: merge (upsert by key) destinations, run-after triggers | c377412 | missing |
| Connectors: file sources, certificates, schema catalog | 3a5e646 | FAQ lists DBs + Excel/CSV only |
| Auth: login history, admin 2FA policy, cross-site write guard | 1254a5f | missing from security copy |
| Desktop app for Windows | 9cd7290 | missing |
| What's new page, v0.1.0 release notes | 1db564b | missing from nav/footer |
| Alerts, metrics, reports, templates, governance, usage (app routes) | — | check each against copy |

Before writing, confirm each row in the running app (the screenshot pass below does this). Nothing goes on the site
that I can't see working.

## 2. Screenshots from the app

Current images: 5 files in `frontend/public/product/` (ask, dashboard, governance, pipeline, sql), captured
2026-12-06 from a seeded local workspace "Acme Retail". They predate most of the table above.

Approach: a repeatable Playwright script, not hand captures.

1. `frontend/scripts/capture-shots.mjs`: signs in to the local app (backend on :8000, `next dev` on :3000),
   opens each screen at 1440×900, deviceScaleFactor 2, dark theme, waits for charts to settle, hides the cursor
   and toasts, writes `public/product/<name>.webp` (2880×1800, quality ~85).
2. A seed step so captures are the same every run: the existing "Acme Retail" sample workspace, plus a pipeline with
   a merge destination, a dataset with two versions, a masked column, one alert and a line chart long enough to show
   a forecast. Fake company, fake rows: no customer data in any image.
3. `npm run shots` to re-run after UI changes.

Shot list (≈12; each one maps to a section in §3):

| File | Screen | Shows |
|---|---|---|
| dashboard.webp | /dashboards/:id | hero: Sales dashboard (refresh) |
| ask.webp | ⌘K Ask | question → answer with cited sources |
| ask-chart.webp | Ask result | chart with a forecast and a flagged point |
| sql.webp | /sql | workbench with results |
| pipeline.webp | /pipelines/:id | Bronze → Silver → Gold with a merge step |
| pipeline-runs.webp | pipeline runs | run-after trigger, run history |
| connections.webp | /connections | DB + file sources, schema catalog |
| lineage.webp | /lineage | dataset → dashboard graph |
| versions.webp | /data/:id versions | two dataset versions side by side |
| governance.webp | /governance | masked column, rule by role |
| alerts.webp | /alerts | an alert on a metric |
| desktop.webp | Electron window | the Windows app |

## 3. Copy rewrite, page by page

Order of work (homepage first, one page per review round, shown on localhost before pushing):

1. **Homepage** (`(marketing)/page.tsx`, hero, data-flow, how-it-works, database-section, StatsBand, FAQ, meta).
   - Hero: keep "Connect your data. Ask it anything." as option A; draft 2 alternatives that name the checked,
     cited answer (the real new differentiator). Subline names the three things a visitor can picture.
   - Data flow: sources → Bronze → Silver → Gold → two teams; add merge and versions in one line each.
   - How it works: 3 steps (connect, build, ask), each with a new screenshot.
   - New short section "Trust the answer": cited sources, checks against the data, lineage, masking. One idea.
   - Stats band: product facts only (connectors count, screens, etc.), no usage numbers we don't have.
   - FAQ: update connectors answer (file sources, certificates), add "Does the AI see my data?" and
     "Is there a desktop app?".
   - Meta title/description and JSON-LD `featureList` in step with the page.
2. **Product pages**: `/product/analytics` (Vyuham: Ask, dashboards, forecasts, alerts, reports) and
   `/product/data-engineering` (Kaveri: connectors, pipelines, merge, versions, lineage, quality).
3. **Integrations, pricing highlights, about, footer/nav** (What's new link, desktop download).
4. **Docs** (`content/docs/*.mdx`): new guides for lineage, versions, merge destinations, forecasts; then
   `npm run content:sync` so the enquiry agent answers from the new text.

Rules for every line: three-question gate (picturable, falsifiable, fails the swap test), no AI tells
(no "not X but Y", no negation lists, no em dashes in headlines), connectors named only if
`backend/app/connectors` ships them, no invented customers, logos or metrics (`[NEED: …]` instead).

Deliverable per page: copy doc (sections, 2–3 headline/CTA options with a reason each, meta), then the code edit,
then a localhost review, then commit + push to main and confirm the Vercel deploy.

## 4. Open decisions (owner)

- Uncommitted homepage work (data-flow.tsx, how-it-works.tsx, removed problem-solution and governance sections):
  build on it, or start from the last commit?
- Scope of this round: homepage only, or homepage + both product pages?
- Proof: any real customer quote, logo or usage number allowed on the site yet? (Earlier note says the owner has some.)
- Desktop app: is it public enough to advertise with a download link?
