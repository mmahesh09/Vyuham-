"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { ConnectorLogo } from "@/features/connectors/connector-logo";
import { isConnectable, matches, type ConnectorStatus } from "@/features/connectors/status";
import { ConnectorStatusBadge } from "@/features/connectors/status-badge";

import "./integrations-browser.css";

export type IntegrationCard = { id: string; name: string; category: string; status: ConnectorStatus; description: string };
type Props = { categories: { id: string; label: string }[]; connectors: IntegrationCard[] };

const FIRST = 24;

/** Follows ?category= in the address, which the navbar links to. Apart, so the list itself stays in the page's HTML. */
function CategoryFromUrl({ onChange }: { onChange: (category: string | null) => void }) {
  const category = useSearchParams().get("category");
  useEffect(() => onChange(category), [category, onChange]);
  return null;
}

/**
 * Every connector, already sorted, with categories and a search over it. The whole list is in the page's HTML: what a
 * filter or "Load more" leaves out is only hidden, so search engines and the browser's cache have it all.
 */
export function IntegrationsBrowser({ categories, connectors }: Props) {
  const [category, setCategory] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const follow = useCallback((id: string | null) => setCategory(categories.some((c) => c.id === id) ? id : null), [categories]);

  const found = connectors.filter((c) => (!category || c.category === category) && matches(c, query));
  const shown = new Set((all ? found : found.slice(0, FIRST)).map((c) => c.id));
  const tabs = [{ id: null, label: "All", count: connectors.length }, ...categories.map((c) => ({ ...c, count: connectors.filter((x) => x.category === c.id).length }))];

  const pick = (id: string | null) => {
    setCategory(id);
    window.history.replaceState(null, "", id ? `?category=${id}` : window.location.pathname);
  };
  const clear = () => {
    setQuery("");
    input.current?.focus();
  };
  const loadMore = () => {
    // The button goes away, so the keyboard carries on from the first card it added
    const next = found[FIRST]?.id;
    setAll(true);
    requestAnimationFrame(() => list.current?.querySelector<HTMLAnchorElement>(`[data-id="${next}"] a`)?.focus());
  };

  return (
    <>
      <Suspense fallback={null}>
        <CategoryFromUrl onChange={follow} />
      </Suspense>
      <div className="i-bar">
        <div role="group" aria-label="Category" className="i-tabs">
          {tabs.map((t) => (
            <button key={t.label} type="button" aria-pressed={category === t.id} onClick={() => pick(t.id)}>
              {t.label} <span>{t.count}</span>
            </button>
          ))}
        </div>
        <div className="i-search">
          <Search aria-hidden />
          <input ref={input} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" aria-label="Search integrations" />
          {query && (
            <button type="button" onClick={clear} aria-label="Clear search">
              <X aria-hidden />
            </button>
          )}
        </div>
      </div>
      <p role="status" className="visually-hidden">
        {found.length === 1 ? "1 integration" : `${found.length} integrations`}
      </p>

      <ul ref={list} className="i-grid">
        {connectors.map((c) => {
          const live = isConnectable(c.status);
          return (
            <li key={c.id} data-id={c.id} hidden={!shown.has(c.id)} className="i-card">
              <div className="i-card__top">
                <ConnectorLogo id={c.id} name={c.name} />
                <ConnectorStatusBadge status={c.status} />
              </div>
              <h3>{c.name}</h3>
              <p>{c.description}</p>
              <Link href={live ? `/integrations/${c.id}` : "/signup"} prefetch={false} className="i-card__go">
                {live ? "See how it connects" : "Request"}
                <span className="visually-hidden">: {c.name}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      {found.length === 0 && (
        <div className="i-none">
          <p className="s-h3">Nothing called “{query.trim()}” here yet.</p>
          <p className="s-body">
            Check the spelling or look in every category. Data you can export as CSV or Excel already works as an upload.
          </p>
          <button type="button" className="s-btn s-btn--ghost s-btn--s" onClick={() => { pick(null); clear(); }}>
            Show all integrations
          </button>
        </div>
      )}
      {found.length > shown.size && (
        <button type="button" className="s-btn s-btn--ghost i-more" onClick={loadMore}>
          Load more
        </button>
      )}
    </>
  );
}
