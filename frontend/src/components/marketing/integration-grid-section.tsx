"use client";

import { ChevronDown, Plus, Search } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { LogoImage } from "@/features/connectors/connector-logo";
import { BUILT_STATUSES, emptyCells, filterGrid, GRID_CATEGORIES, gridEntries, type GridIntegration, INTEGRATION_LABEL, type IntegrationStatus, type IntegrationStatuses } from "@/features/integrations/grid";

import "./integration-grid-section.css";

/** Two rows on a wide screen, before "Show all". A phone shows the first half of them (data-short in the CSS). */
const FIRST = 12;
/** Small logos in the "Show all" row, a taste of what it opens. */
const PREVIEW = 9;
/** Logos fill their square differently. These factors make them look the same size; 1 for the rest. */
const OPTICAL: Record<string, number> = {
  "aws-s3": 0.84, bigquery: 1.08, cassandra: 1.34, clickhouse: 0.82, databricks: 1.06, duckdb: 0.94, kafka: 1.06, looker: 1.1, meltano: 1.06,
  metabase: 1.06, minio: 1.14, mongodb: 1.1, mysql: 1.1, oracle: 1.2, "power-bi": 0.94, redshift: 0.84, "sql-server": 1.06, superset: 1.24,
};
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The brand's own logo in its own colours; the status is the dot and label under it. */
function Mark({ entry: { integration_id: id, logo, name } }: { entry: GridIntegration }) {
  return logo ? <LogoImage id={id} src={logo} size={64} className="eco__logo" /> : <span aria-hidden className="eco__word">{name}</span>;
}

function Status({ status }: { status: IntegrationStatus }) {
  return (
    <span className="eco__status">
      <span aria-hidden className="eco__dot" />
      {INTEGRATION_LABEL[status]}
    </span>
  );
}

function Row({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{items.length === 1 ? items[0] : <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>}</dd>
    </div>
  );
}

function Details({ entry: e }: { entry: GridIntegration }) {
  const ours = e.documentation_url.startsWith("/");
  return (
    <div data-status={e.status}>
      <header>
        {e.logo && <Mark entry={e} />}
        <div>
          <h3 id="eco-name">{e.name}</h3>
          <Status status={e.status} />
        </div>
        <form method="dialog">
          <button className="d-btn d-btn--s">Close</button>
        </form>
      </header>
      <p>{e.description}</p>
      <dl>
        {/* The note explains the built status; staff may have set another one since */}
        {e.status === BUILT_STATUSES[e.integration_id] && <Row label="Where it stands" items={[e.note]} />}
        <Row label="What it can do" items={e.supported_features} />
        <Row label="What you need" items={e.requirements} />
        <Row label="How you sign in" items={e.auth_methods} />
        <Row label="Operations" items={e.operations} />
        {e.status === "integrated" && e.last_verified_at && <Row label="Last tested" items={[DATE.format(new Date(e.last_verified_at))]} />}
      </dl>
      {ours ? (
        <Link href={e.documentation_url} className="s-link">
          Read the guide
        </Link>
      ) : (
        <a href={e.documentation_url} target="_blank" rel="noopener noreferrer" className="s-link">
          {e.name} documentation<span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      )}
    </div>
  );
}

/** On the homepage, after the demo: every tool on our list and how far along it is, what works first. */
export function IntegrationGridSection({ statuses }: { statuses: IntegrationStatuses }) {
  const entries = useMemo(() => gridEntries(statuses), [statuses]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<GridIntegration | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const filtering = Boolean(query.trim() || category || status);
  const found = filterGrid(entries, { query, category, status });
  const shown = filtering || open ? found : found.slice(0, FIRST);
  const counts = (Object.keys(INTEGRATION_LABEL) as IntegrationStatus[]).map((s) => ({ s, n: entries.filter((e) => e.status === s).length })).filter((c) => c.n > 0);

  const show = (entry: GridIntegration) => {
    flushSync(() => setPicked(entry)); // filled before it opens, so focus lands on Close
    dialog.current?.showModal();
  };
  const clear = () => {
    setQuery("");
    setCategory("");
    setStatus("");
    search.current?.focus();
  };

  return (
    <section aria-labelledby="eco-title" className="eco">
      <div className="d-in">
        <div className="d-head">
          <h2 id="eco-title" className="d-h2">
            Our integration ecosystem
          </h2>
          <p className="d-lead">Explore the technologies connected to Vyuham and discover the integrations we&apos;re building next.</p>
        </div>

        <div className="eco__tools">
          <div role="group" aria-label="Status" className="eco__filters">
            <button type="button" aria-pressed={!status} onClick={() => setStatus("")}>
              All {entries.length}
            </button>
            {counts.map(({ s, n }) => (
              <button key={s} type="button" data-status={s} aria-pressed={status === s} onClick={() => setStatus(s)}>
                <span aria-hidden className="eco__dot" />
                {INTEGRATION_LABEL[s]} {n}
              </button>
            ))}
          </div>
          <div className="eco__search">
            <Search aria-hidden />
            <input ref={search} type="search" name="integration" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search integrations" />
          </div>
          <div className="eco__pick">
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
              <option value="">All categories</option>
              {GRID_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden />
          </div>
        </div>
        <p role="status" className="visually-hidden">
          {filtering ? `${found.length} of ${entries.length} integrations` : ""}
        </p>

        {shown.length > 0 ? (
          <ul className="eco__grid" data-short={!filtering && !open ? "" : undefined}>
            {shown.map((e, i) => (
              <li key={e.integration_id} style={{ "--col": i % 6, "--fit": OPTICAL[e.integration_id] ?? 1 } as CSSProperties}>
                <button type="button" aria-haspopup="dialog" data-status={e.status} className="eco__cell" onClick={() => show(e)}>
                  <Status status={e.status} />
                  <span className="eco__mark">
                    <Mark entry={e} />
                  </span>
                  <span className="eco__caption">
                    <b>{e.name}</b>
                    <span className="eco__desc">{e.description}</span>
                  </span>
                </button>
              </li>
            ))}
            {/* Empty cells finish the last row at each width */}
            {Array.from({ length: 5 }, (_, i) => (
              <li key={i} aria-hidden className="eco__fill" data-at={[6, 4, 2].filter((c) => i < emptyCells(shown.length, c)).join(" ")} />
            ))}
          </ul>
        ) : (
          <div className="eco__none">
            <h3>{query.trim() ? `Nothing called “${query.trim()}” matches.` : "Nothing matches these filters."}</h3>
            <p>Check the spelling, or clear the search and filters.</p>
            <button type="button" className="d-btn d-btn--s" onClick={clear}>
              Clear all
            </button>
          </div>
        )}

        {!filtering && (
          <button type="button" className="eco__more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {!open && (
              <span aria-hidden className="eco__peek">
                {found.slice(FIRST, FIRST + PREVIEW).map((e) => e.logo && <LogoImage key={e.integration_id} id={e.integration_id} src={e.logo} size={24} />)}
              </span>
            )}
            <span>{open ? "Show fewer" : `Show all ${entries.length}`}</span>
            <Plus aria-hidden />
          </button>
        )}
      </div>

      {/* A click on the backdrop lands on the dialog itself */}
      <dialog ref={dialog} aria-labelledby="eco-name" className="eco__dialog" onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
        {picked && <Details entry={picked} />}
      </dialog>
    </section>
  );
}
