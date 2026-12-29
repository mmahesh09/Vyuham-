# AI for Vyuham: prevent data leaks and catch failures early

## Context

Where AI would help Vyuham most, with **data leaks** as the security concern and **reliability** as the optimization goal.

**Short answer:** start with a *failure early warning*. It has the highest value, costs almost nothing and doesn't need customer history. Simple rules do the detecting. AI only explains the problem, and a person decides what to do.

**Status:** a plan only, written 28 December 2026. Days 1–5 of part 6 were written on 29 December 2026 and aren't deployed. Building anything else is a separate decision.

### What the code shows today
- **The outage was invisible.** The status page checks the API, database, jobs and storage, but not queries (`backend/app/status.py`). In SQL Lab the engine starts before the code that records failures (`backend/app/routers/sql_lab.py`), so those failures never reached the query log. `/health/ready` now checks the engine, but nothing alerts you.
- **Sensitive columns are already scanned** with rules and masked by policy (`scan_dataset` in `backend/app/governance.py`). Values in number columns aren't sampled, so a phone number stored as a number is found only if its column name gives it away.
- **Exports are recorded in two places.** SQL exports are in the audit log as `data.export`, with the row count and datasets. Report exports are in `report_runs`. Nothing looks at them for unusual use yet.
- **Guardrails aren't built.** `backend/app/guardrails` is only a description of future checks for prompt injection and personal data, with no code.

### Assumptions
- One or two people, with close to zero extra spend.
- No AI key in the project, so anything using a language model stays off until you add one on the server.
- Free 512 MB server, which sleeps when idle. Few customers yet, so little history to learn from.
- Scores, times and costs marked **(est.)** are my judgement, not measurements.

---

## 1 and 2. Six best uses

### Data leaks

**S1. Find sensitive columns the rules miss**
- **Input:** column names, types, and value *patterns* such as `9999999999`, never real values
- **Model:** today's rules first, then a small text classifier for unclear columns
- **Output:** a suggested label, a confidence and a reason
- **Action:** mask the column for viewers and shared links until reviewed
- **Runs:** in batches, after each upload or refresh
- **Human review:** the workspace owner confirms or dismisses each label. A person's label is never overwritten, as today

**S2. Spot unusual data access and exports**
- **Input:** `query_executions` (who, which datasets, row count, time), `audit_logs` (`data.export`), `report_runs`, `login_events`. No SQL text or values
- **Model:** statistics that compare each person with their own normal use. Isolation Forest later, once there is enough history
- **Output:** a risk score and a plain reason, such as "exported 40 times more rows than usual, from a new device"
- **Action:** alert the workspace owner
- **Runs:** in batches, every 15 minutes
- **Human review:** always, before anyone is blocked or accused. No automatic lockouts

**S3. Check text before it leaves the platform**
- **Input:** AI prompts and answers, and newly shared dashboards
- **Model:** pattern rules plus a small personal-data model
- **Output:** allow, hide the value, or hold
- **Action:** hide values automatically, and hold a public share that contains sensitive data
- **Runs:** in real time
- **Human review:** the owner approves any held share

### Reliability

**R1. Failure early warning (recommended first)**
- **Input:** `/health/ready`, `status_checks`, failed jobs and pipeline runs, response times
- **Model:** fixed rules and simple statistics. Optionally, a small language model writes a short explanation from error types and counts
- **Output:** what is broken, since when, who is affected, and the likely area
- **Action:** email staff and draft a status page incident
- **Runs:** checks every minute, explanation only when an incident opens
- **Human review:** a person publishes the incident and makes any fix

**R2. Group errors and suggest the cause**
- **Input:** cleaned error messages, code module, release, matching help articles
- **Model:** text similarity for grouping, then a small language model for the summary
- **Output:** one summary per group, with a likely cause and matching article
- **Action:** draft a support reply or a task
- **Runs:** in batches, hourly
- **Human review:** staff approve every reply and code change

**R3. Predict slow or memory-heavy queries**
- **Input:** data scanned, row count, duration, query fingerprint
- **Model:** a small decision-tree model
- **Output:** expected time and the chance of running out of memory
- **Action:** warn the person and suggest a filter
- **Runs:** trained in batches, predicts in real time
- **Human review:** the person decides whether to run it. Never blocked on a prediction alone

---

## 3. Ranking

All scores are **(est.)**, from 1 (low) to 5 (high). For cost and difficulty, lower is better.

| Rank | Use | Impact | Cost | Difficulty | Why |
|---|---|---|---|---|---|
| 1 | **R1 Failure early warning** | 5 | 1 | 2 | Would have caught the query outage. Needs no history |
| 2 | **S1 Sensitive columns** | 5 | 1 | 2 | Prevents leaks instead of reporting them. Extends an existing scanner |
| 3 | **S2 Unusual access and exports** | 5 | 1 | 3 | Very useful, but it needs weeks of history first |
| 4 | **S3 Check text before it leaves** | 4 | 2 | 4 | Becomes essential before the AI agent is turned on |
| 5 | **R2 Group errors** | 3 | 2 | 3 | Saves time once there are many errors |
| 6 | **R3 Predict heavy queries** | 2 | 1 | 4 | Too little data today. Current memory and time limits already help |

---

## 4. Securing the AI itself

| Risk | Protection |
|---|---|
| **Prompt injection** (hidden instructions in data) | Treat file contents, column names and errors as data, never instructions. Accept only a fixed answer format, and check it in code. No instruction in the prompt is enough by itself, so also limit what the AI is able to do |
| **Data leaks** | Send counts, types and patterns, not customer values. Clean text first with the existing `redact_text` and `scrub`. Keep each workspace separate in queries, caches and training. Don't log full prompts |
| **Model theft** | Keep keys only on the server. Require sign-in, rate limits and monthly credits. Keep trained models in private storage. Never return raw scores that help someone copy or evade the model |
| **Excessive permissions** | Read-only access to only the log tables it needs. No tools that delete, share, email customers or change access. Code sends the alert, not the model |

**Also:**
- Record every AI decision: model version, input type, result, and who reviewed it.
- Keep one off switch. If the AI fails, the plain rule-based alert still goes out.
- Before launch, test with hostile column names and error messages.

**A human must always approve:** blocking an account, removing a mask, sharing held data, publishing an incident, replying to a customer, and changing code or the database.

---

## 5. Making it faster and cheaper

In this order, because the first ones save the most here:

1. **Don't call AI when a rule is enough.** Most checks should never reach a model.
2. **Use the smallest model that passes your tests.** Your cost script lists the smallest Claude model, `claude-haiku-5-5`, at $0.10 per million tokens read and $0.50 per million written (26 Dec 2026). An explanation of 3,000 tokens in and 400 out would cost about **$0.0005 (est.)**, so 200 a month is about **$0.10 (est.)**.
3. **Cache.** Reuse the explanation for the same error type and release. Rescan a column only when its data changes. Never share a cache between workspaces.
4. **Batch.** Score access logs every 15 minutes, and send unclear columns together in one request.
5. **Quantize.** This stores a model's numbers in 8 bits instead of 32, for about a quarter of the size **(est.)** and a small loss of accuracy. It only applies to models you host, such as the S1 classifier. Test accuracy before and after. With 512 MB for everything, don't host a language model on this server.

Limits to set from day one: a maximum answer length, a 10-second timeout, a monthly spending cap, and one explanation per incident.

---

## 6. 30-day plan for R1, failure early warning

| Days | Work | Done when |
|---|---|---|
| **1–5: See failures** | Add "Queries" to the status checks, reusing `_check_query_engine`. Record failures that happen while the engine starts | Setting the memory limit to a bad value in a test shows Queries as down |
| **6–10: Tell someone** | Email staff after 3 failed checks in a row, once per incident, and again on recovery. Add an hourly check of `/health/ready` from GitHub, because a server that is down can't report itself | A test outage sends one alert and one recovery email |
| **11–17: Learn what's normal** | Compare failure rates and response times with the last 7 days. Run silently, sending no alerts | A week of results to review |
| **18–23: Explain** | Add the short explanation with the small model, using error types and counts only. Skip this if there is no AI key: alerts still work | 20 past or made-up incidents reviewed by a person |
| **24–27: Attack it** | Test hostile error text, a slow or missing AI service, and repeated failures | Alerts still arrive in every case |
| **28–30: Decide** | Turn on alerts, compare with the targets, then choose whether to start S1 | You make a go or no-go decision |

### Success measures (targets are est.)

| Measure | Target |
|---|---|
| Time to notice a total query failure while the server is awake | Under 5 minutes. The last one took days |
| Time to notice that the whole server is down | Under 70 minutes, using the free hourly check |
| Test outages detected | 10 out of 10 |
| False alarms | No more than 1 a week |
| Explanations a person rates as correct | At least 16 out of 20 |
| Customer values sent to the AI | 0 |
| Extra cost | Under $1 a month |

**Limits:** checks inside the server stop while it sleeps. Alert emails need `RESEND_API_KEY` set in Render. The hourly check wakes the database, which uses some of Neon's free allowance.

