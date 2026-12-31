"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { StatusBadge } from "@/components/ui/status-badge";
import type { DIRECTORY_CATEGORIES, IntegrationEntry } from "@/content/integrations-directory";
import { ConnectorLogo } from "@/features/connectors/connector-logo";
import { matches } from "@/features/connectors/status";

import "./integrations-browser.css";

type Props = { categories: typeof DIRECTORY_CATEGORIES; entries: IntegrationEntry[] };

/** Follows ?category= in the address, which the navbar links to. Apart, so the list itself stays in the page's HTML. */
function CategoryFromUrl({ onChange }: { onChange: (category: string | null) => void }) {
  const category = useSearchParams().get("category");
  useEffect(() => onChange(category), [category, onChange]);
  return null;
}

function Card({ entry: { id, name, status, description, docs } }: { entry: IntegrationEntry }) {
  return (
    <li className="i-card">
      <ConnectorLogo id={id} name={name} />
      <div>
        <h4>
          {name} <StatusBadge status={status} />
        </h4>
        <p>{description}</p>
        {docs && (
          <Link href={docs.href} prefetch={false} className="i-card__go">
            {docs.label}
            <span className="visually-hidden">: {name}</span>
          </Link>
        )}
      </div>
    </li>
  );
}

/**
 * What connects today, a category at a time, then what is still to come, kept apart and without a way to connect it.
 * The categories and the search work on both lists.
 */
export function IntegrationsBrowser({ categories, entries }: Props) {
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const follow = useCallback((id: string | null) => setCategory(categories.some((c) => c.id === id) ? id : null), [categories]);

  const found = entries.filter((e) => (!category || e.category === category) && matches(e, query));
  const works = found.filter((e) => e.status === "available" || e.status === "beta");
  const later = found.filter((e) => !works.includes(e));
  const searching = query.trim() !== "";
  // A search leaves out the categories it finds nothing in; without one, an empty category says why it is empty
  const groups = categories
    .filter((c) => !category || c.id === category)
    .map((c) => ({ ...c, entries: works.filter((e) => e.category === c.id) }))
    .filter((c) => !searching || c.entries.length > 0);

  const pick = (id: string | null) => {
    setCategory(id);
    window.history.replaceState(null, "", id ? `?category=${id}` : window.location.pathname);
  };
  const clear = () => {
    setQuery("");
    input.current?.focus();
  };

  return (
    <>
      <Suspense fallback={null}>
        <CategoryFromUrl onChange={follow} />
      </Suspense>
      <div className="i-bar">
        <div role="group" aria-label="Category" className="i-tabs">
          {[{ id: null, label: "All" }, ...categories].map((t) => (
            <button key={t.label} type="button" aria-pressed={category === t.id} onClick={() => pick(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="i-search">
          <Search aria-hidden />
          <input ref={input} type="search" name="q" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search integrations" />
          {query && (
            <button type="button" onClick={clear} aria-label="Clear search">
              <X aria-hidden />
            </button>
          )}
        </div>
      </div>
      <p role="status" className="visually-hidden">
        {works.length} working, {later.length} coming soon
      </p>

      {groups.map((c) => (
        <section key={c.id} id={c.anchor} aria-labelledby={`cat-${c.id}`} className="i-group">
          <div>
            <h3 id={`cat-${c.id}`}>{c.label}</h3>
            <p>{c.text}</p>
          </div>
          {c.entries.length > 0 ? (
            <ul className="i-grid">
              {c.entries.map((e) => (
                <Card key={e.id} entry={e} />
              ))}
            </ul>
          ) : (
            <p className="i-empty">{c.empty ?? "Nothing in this category works yet."}</p>
          )}
        </section>
      ))}

      {found.length === 0 && (
        <div className="i-none">
          <p className="s-h3">Nothing called “{query.trim()}” here.</p>
          <p className="s-body">Check the spelling or look in every category. Data you can export as CSV or Excel already works as an upload.</p>
          <button
            type="button"
            className="s-btn s-btn--ghost s-btn--s"
            onClick={() => {
              pick(null);
              clear();
            }}
          >
            Show all integrations
          </button>
        </div>
      )}

      {later.length > 0 && (
        <section aria-labelledby="later-title" className="i-later">
          <div>
            <h3 id="later-title">Not available yet</h3>
            <p>You can&apos;t connect these today. We move each one up the page when it works.</p>
          </div>
          <ul className="i-grid">
            {later.map((e) => (
              <Card key={e.id} entry={e} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
