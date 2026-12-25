# Vyuham

**One copy of your data. Two teams working on it.**

Ask your data in plain English, build pipelines in SQL, and mask sensitive columns, all in one workspace.

🌐 **Live site:** [vyuham-six.vercel.app](https://vyuham-six.vercel.app)
&nbsp;·&nbsp; [Start for free](https://vyuham-six.vercel.app/signup)
&nbsp;·&nbsp; [Try the sample data](https://vyuham-six.vercel.app/try)

> **Free during the beta.** No card needed, and nothing is charged until paid plans open.

---

## The problem

Most small teams juggle four tools: a spreadsheet, a script, a pipeline tool and a BI tool. Each one keeps its own copy of the data and its own rules, so numbers drift apart and access is hard to control.

Vyuham replaces that with **one workspace where the same tables serve every step**: from raw data, to clean tables, to the answer on a dashboard, under one set of access rules.

## Who it's for

- Teams where **engineers prepare data** and **analysts or business users ask questions**
- Small companies where **one person does both**

## What's inside

| Area | For | What it does |
| --- | --- | --- |
| **Kaveri** | Engineering teams | Connections, Bronze-to-Gold pipelines, quality gates, and SQL with dynamic tables |
| **Vyuham** | Analytics teams | Plain-English questions, dashboards, metrics, alerts and reports |
| **Governance** | Both teams | Finds sensitive columns and masks them by role across queries, exports, dashboards and share links |

## How it works

1. **Connect:** upload Excel or CSV files, or connect read-only to PostgreSQL or MySQL (MariaDB works through the MySQL option).
2. **Build:** design pipelines on a visual canvas and schedule Gold tables.
3. **Check:** add quality rules for not-null, unique, range and pattern checks.
4. **Ask:** type a question in plain English, or write SQL in the Workbench.
5. **Share:** publish dashboards, reports and links, with sensitive data masked by role.

## Features

### Data engineering (Kaveri)
- Read-only database connections and file uploads
- Visual pipeline canvas with scheduled Gold tables
- Quality checks that stop bad data moving forward
- SQL Workbench with dynamic tables that refresh their upstream tables first

### Analytics (Vyuham)
- Plain-English questions answered with one line, a chart and the query behind it
- Dashboards with explanatory sentences, a shared date filter and templates
- Metrics catalog to keep definitions consistent
- Alerts, scheduled PDF or Excel/CSV reports, and share links

### Governance and security
- Automatic detection and role-based masking of sensitive columns
- Roles: owner, admin, analyst and viewer
- Audit log of activity

### Optional AI
- SQL help while you write queries
- An AI Data Engineer that drafts pipelines for a person to approve
- The AI sees only table and column names, never sensitive values

## Pricing

Prices are in Indian rupees, before taxes. **Nothing is charged during the beta.**

| Plan | Price |
| --- | --- |
| Free | ₹0 (1 user, 1 workspace) |
| Starter | ₹999 / month |
| Pro *(recommended)* | ₹2,999 / month |
| Business and Enterprise | Contact sales |

Full comparison: [vyuham-six.vercel.app/pricing](https://vyuham-six.vercel.app/pricing)

## Links

| Page | Link |
| --- | --- |
| Sample data | [/try](https://vyuham-six.vercel.app/try) |
| Pricing | [/pricing](https://vyuham-six.vercel.app/pricing) |
| Help centre | [/help](https://vyuham-six.vercel.app/help) |
| Support | [/support-center](https://vyuham-six.vercel.app/support-center) |
| System status | [/status](https://vyuham-six.vercel.app/status) |
| Blog | [/blog](https://vyuham-six.vercel.app/blog) |
| About | [/about](https://vyuham-six.vercel.app/about) |

## Current limitations

- Google Sheets import needs a sheet shared by link, refreshed hourly or daily; private sheets and live sync are not yet available
- Pipelines run SQL only, with no Python, Spark or notebooks
- Databases must be reachable by the service; private network connectivity and change-data capture are not provided

## Ownership

Vyuham is a private, proprietary project and is not open source. No part of it may be copied, modified or distributed without the owner's written consent.

See the [Terms](https://vyuham-six.vercel.app/terms) and [Privacy Policy](https://vyuham-six.vercel.app/privacy).

© 2026 Vyuham. All rights reserved.
