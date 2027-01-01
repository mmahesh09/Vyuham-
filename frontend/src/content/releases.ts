/**
 * Vyuham release notes, newest first. The in-app "What's new" page (/whats-new) renders these; the same text is
 * published as the GitHub release for each tag. Written by the release-notes skill (frontend/.claude/skills).
 */
export type ReleaseSection = { title: string; body: string[] };
export type Release = {
  version: string;
  date: string; // ISO date
  title: string;
  summary: string;
  sections: ReleaseSection[];
};

export const RELEASES: Release[] = [
  {
    version: "0.1.0",
    date: "2026-12-10",
    title: "Run Vyuham on your own server",
    summary:
      "Some teams can't put their data in someone else's cloud. This release was built so the whole platform can run on a machine you control, and your data never has to leave it. The download isn't public yet: it is coming soon.",
    sections: [
      {
        title: "Your data stays on your server",
        body: [
          "Vyuham runs on your own computer or server with Docker Compose. The app, its Postgres database, the background jobs and every file you upload live on that machine.",
          "Connections can reach databases on your private network, so you can work with internal systems without opening them to the internet. Database passwords are stored encrypted.",
          "Nothing calls out by default. AI, product analytics and outgoing email stay off until an administrator turns them on.",
        ],
      },
      {
        title: "Data engineering",
        body: [
          "Upload Excel or CSV files, or connect read-only to PostgreSQL, MySQL and MariaDB, SQL Server and Amazon Redshift. Tables copy in the background and can sync incrementally.",
          "Build Bronze-to-Gold pipelines on a visual canvas. Run them on a schedule, after another pipeline, or as a backfill, and write results by replacing or merging on a key.",
          "Quality checks (not-null, unique, range, pattern and more) can block bad data before it moves on. The SQL Workbench, dynamic tables, dataset versions and a workspace-wide lineage graph round it out.",
        ],
      },
      {
        title: "Analytics",
        body: [
          "Ask a question in plain English and get one line, a chart and the query behind it, with a note on how the answer was worked out.",
          "Dashboards have variables, a shared date filter, auto-refresh, annotations, pivots, and forecasts with unusual points flagged on line charts.",
          "Keep definitions consistent in the metrics catalog, and send alerts, scheduled PDF, Excel or CSV reports and share links.",
        ],
      },
      {
        title: "Governance and security",
        body: [
          "Vyuham finds sensitive columns and masks them by role on every path that reads data: queries, exports, dashboards and share links. Roles are owner, admin, analyst and viewer, and an audit log records activity.",
          "Sign-in supports two-factor codes and passkeys, checks for breached passwords, keeps a login history and a device list, and lets admins require two-factor for everyone.",
        ],
      },
      {
        title: "Optional AI",
        body: [
          "AI helps with SQL, answers Ask questions and drafts pipelines for a person to approve. It is off until an administrator adds an Anthropic API key. Without one, Ask uses its own keyword matching and nothing leaves your server.",
          "With AI on, the model sees table and column names and a few example values, never example values from columns marked sensitive. SQL you ask it to explain or fix is sent as written.",
        ],
      },
      {
        title: "Teams",
        body: ["Organizations hold several workspaces, each with its own members, invites and roles."],
      },
    ],
  },
];
