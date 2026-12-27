import { Check, Database, ListChecks, ShieldCheck, Sparkles, X } from "lucide-react";

import { Seen } from "@/components/marketing/seen";

import "./home-visuals.css";

/*
 * The homepage's drawings. Figures and wording are the sample workspace's own (public/product/*.webp): change one,
 * change the other. All motion is CSS and plays each time it comes into view (seen.tsx); the finished drawing is the resting state.
 */

const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

function Panel({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <Seen className="v-seen" replay>
      <div role="img" aria-label={label} className={`v-panel ${className ?? ""}`}>
        {children}
      </div>
    </Seen>
  );
}

/* ---------- The three service panels, then the read-only card ---------- */

/** What Vyuham hands you when a login could change data (backend/app/connectors/postgres.py). */
const READER_SQL = [
  [["k", "CREATE ROLE"], ["", " vyuham_reader"]],
  [["k", "  LOGIN PASSWORD"], ["s", " '••••••••••••'"]],
  [["k", "  CONNECTION LIMIT"], ["s", " 5"], ["", ";"]],
  [["k", "GRANT USAGE ON SCHEMA"], ["", " public"]],
  [["k", "  TO"], ["", " vyuham_reader;"]],
  [["h", "GRANT SELECT"], ["k", " ON ALL TABLES"]],
  [["k", "  IN SCHEMA"], ["", " public"], ["k", " TO"], ["", " vyuham_reader;"]],
];

export function ReaderVisual() {
  return (
    <div className="v-panel v-panel--card" role="img" aria-label="The SQL Vyuham gives you for a database user that can only read: create the role vyuham_reader, then grant it SELECT and nothing else.">
      <div className="v-card v-code">
        <p className="v-card__top">
          <Database aria-hidden /> PostgreSQL <span>Read-only user</span>
        </p>
        <pre>
          {READER_SQL.map((line, i) => (
            <code key={i}>
              {line.map(([kind, text]) => (
                <span key={text} data-t={kind || undefined}>
                  {text}
                </span>
              ))}
            </code>
          ))}
        </pre>
      </div>
    </div>
  );
}

/** An illustration of a run: what each check does to a row that fails it (quality checks can drop rows). */
const LANES: { id: string; day: string; fails?: string }[] = [
  { id: "10001", day: "2025-12-01" },
  { id: "10002", day: "2025-12-01" },
  { id: "10002", day: "2025-12-01", fails: "Duplicate" },
  { id: "10003", day: "2025-12-01" },
  { id: "null", day: "2025-12-01", fails: "No order_id" },
  { id: "10004", day: "2025-12-01" },
  { id: "10005", day: "2025-12-01" },
];

export function EngineeringVisual() {
  return (
    <Panel label="Rows travelling from raw_orders through a quality gate to a Gold table. A duplicate and a row without an order_id are stopped at the gate; the other five pass.">
      <div className="v-card v-lanes">
        <p className="v-lanes__heads">
          <span>raw_orders</span>
          <span>
            <ShieldCheck aria-hidden /> Quality gate
          </span>
          <span>Gold table</span>
        </p>
        <ul>
          {LANES.map(({ id, day, fails }, i) => (
            <li key={i} style={at(i)} data-stop={fails ? "" : undefined}>
              <span className="v-lanes__row">
                {fails ? <X aria-hidden /> : <Check aria-hidden />}
                {id}
              </span>
              <small>{fails ?? day}</small>
            </li>
          ))}
        </ul>
        <p className="v-foot">5 rows pass, 2 are held back</p>
      </div>
    </Panel>
  );
}

const CHANNELS = [
  { name: "Direct", revenue: "3.2M", share: 41 },
  { name: "Email", revenue: "1.8M", share: 24 },
  { name: "Ads", revenue: "1.7M", share: 21 },
  { name: "Referral", revenue: "1.1M", share: 14 },
];

export function AskVisual() {
  return (
    <Panel label="The question “revenue by channel”, answered: Direct leads with 41% of total revenue, then Email 24%, Ads 21% and Referral 14%. Used 5,475 rows, all of orders.">
      <div className="v-ask">
        <p className="v-ask__box">
          <span>revenue by channel</span>
          <b>
            <Sparkles aria-hidden /> Ask
          </b>
        </p>
        <div className="v-card v-ask__answer">
          <p className="v-title">Direct leads with 41% of total revenue</p>
          <p className="v-sub">3.2M of 7.8M comes from Direct</p>
          <ul>
            {CHANNELS.map((c, i) => (
              <li key={c.name} style={{ ...at(i), "--w": `${(c.share / CHANNELS[0].share) * 100}%` } as React.CSSProperties}>
                <span>{c.name}</span>
                <i />
                <span>{c.revenue}</span>
              </li>
            ))}
          </ul>
          <p className="v-foot">
            <ListChecks aria-hidden /> Used 5,475 rows, all of orders
          </p>
        </div>
      </div>
    </Panel>
  );
}

/** The worked example in ml-preview.tsx: 200 held-back customers, 58 of whom left. */
const MODELS = [
  { name: "Gradient boosting", right: 84 },
  { name: "Linear model", right: 79 },
  { name: "Always guess “stays”", right: 71 },
];

export function LearningVisual() {
  return (
    <Panel label="An illustration of Predict: the column churned is chosen, three approaches are tested on 200 customers they never saw, and gradient boosting wins with 84% right, against 79% for a linear model and 71% for always guessing.">
      <div className="v-card v-learn">
        <p className="v-card__top">
          Predict a column <span>Illustration</span>
        </p>
        <p className="v-learn__cols">
          {["plan", "orders_90d", "last_login", "churned"].map((c) => (
            <code key={c} data-pick={c === "churned" ? "" : undefined}>
              {c}
            </code>
          ))}
        </p>
        <ul>
          {MODELS.map(({ name, right }, i) => (
            <li key={name} style={{ ...at(i), "--w": right / 100 } as React.CSSProperties}>
              <span>{name}</span>
              <b>{right}% right</b>
              <i />
            </li>
          ))}
        </ul>
        <p className="v-foot">
          <ListChecks aria-hidden /> Tested on 200 customers it never saw
        </p>
      </div>
    </Panel>
  );
}

/* ---------- The three cards: a piece of the product each ---------- */

/** The first rows as a viewer gets them (public/product/check-masked.webp). */
const MASKED = [
  ["10001", "Karthik Pillai", "k***@outlook.com"],
  ["10002", "Asha Joshi", "a***@outlook.com"],
  ["10003", "Sneha Das", "s***@outlook.com"],
  ["10004", "Suresh Rao", "s***@acme.in"],
  ["10005", "Arjun Reddy", "a***@outlook.com"],
];

export function MaskedVisual() {
  return (
    <div className="v-panel v-panel--card" role="img" aria-label="Orders as a viewer sees them: each email address is shortened to its first letter.">
      <div className="v-card v-rows">
        <p className="v-card__top">
          orders <span>Seen as Viewer</span>
        </p>
        <table>
          <tbody>
            {MASKED.map(([id, name, email]) => (
              <tr key={id}>
                <td>{id}</td>
                <td>{name}</td>
                <td>{email}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Some of the services docker-compose.prod.yml starts, as Docker names them. */
const CONTAINERS = ["caddy", "backend", "worker", "redis"];

/** The command in DEPLOY.md, wrapped, and what it brings up. */
export function ServerVisual() {
  return (
    <div className="v-panel v-panel--card" role="img" aria-label="The command that starts Vyuham on your own server: docker compose up, with the production file and your settings. The caddy, backend, worker and redis containers come up.">
      <div className="v-card v-code">
        <p className="v-card__top">Your server</p>
        <pre>
          <code>
            <span data-t="h">docker compose</span> \
          </code>
          <code>{"  -f docker-compose.prod.yml \\"}</code>
          <code>{"  --env-file .env.prod \\"}</code>
          <code>
            {"  "}
            <span data-t="k">up -d --build</span>
          </code>
          {CONTAINERS.map((name) => (
            <code key={name}>
              <span data-t="h">✔</span> <span data-t="s">Container</span> vyuham-{name}-1
            </code>
          ))}
        </pre>
      </div>
    </div>
  );
}
