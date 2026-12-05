de## Teams and accounts

- **Structure:** organisations with several workspaces, email invitations, and four roles: owner, admin, analyst,
  viewer.
- **Collaboration:** tasks, a team calendar, and presence status (Available, Busy, Do not disturb, Out of office and
  more).
- **Plans and usage:** usage limits, AI credits, and a workload and cost report built from measured usage.

## Plans

Prices in Indian rupees, before taxes. Vyuham is free during the beta; paid plans aren't open yet.

| Plan | Price a month | Users | Workspaces | Datasets | Pipeline runs a day |
| --- | --- | --- | --- | --- | --- |
| Free | ₹0 | 1 | 1 | 3 | 2 |
| Starter | ₹999 | 1 | 1 | 5 | 10 |
| Pro | ₹2,999 | 5 | 3 | 25 | 50 |
| Business | ₹7,999 | 15 | 10 | 100 | 200 |
| Enterprise | Custom | Custom | Custom | Custom | Custom |

Annual billing is 20% off. Source: `backend/app/plans.json`.

## Help and the public site

- Help centre, support tickets, a public status page, first-run setup and a product tour.
- Website: landing page, blog, pricing, a `/try` demo with sample data, and an about page.

## Not available yet

- Notebooks, Spark, Python execution and machine learning; pipelines run SQL only.
- AI behind Ask; it follows rules.
- Live Google Sheets sync (it refreshes hourly or daily), and imports of private sheets.
- Connections to databases that aren't reachable from the internet.
- Change data capture (reading a database's change log); incremental syncs re-read changed rows instead.
- Connectors beyond PostgreSQL and MySQL/MariaDB.
- Paid plans; it's free during the beta.
