"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { DotLetter } from "@/components/marketing/dot-letter";
import { FIELDS, slug, TERMS, type FieldKey, type Term } from "@/content/glossary";

const ALPHABET = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const FIELD_NAMES = Object.fromEntries(FIELDS.map(({ key, name }) => [key, name]));
const COUNTS = Object.fromEntries(FIELDS.map(({ key }) => [key, TERMS.filter((t) => t.fields.includes(key)).length]));

type Group = { id: string; title: string; terms: Term[] };

/** Without a search, the terms by letter. With one, those named like it first, then those whose meaning mentions it. */
function groupTerms(query: string, field: FieldKey | null): Group[] {
  const pool = field ? TERMS.filter((t) => t.fields.includes(field)) : TERMS;
  const q = query.trim().toLowerCase();
  if (!q) {
    return ALPHABET.map((letter) => ({ id: `letter-${letter}`, title: letter, terms: pool.filter((t) => t.name[0].toUpperCase() === letter) })).filter((g) => g.terms.length);
  }
  const named = pool.filter((t) => `${t.name} ${t.aka ?? ""}`.toLowerCase().includes(q));
  const starts = (t: Term) => (t.name.toLowerCase().startsWith(q) || t.aka?.toLowerCase().startsWith(q) ? 0 : 1);
  named.sort((a, b) => starts(a) - starts(b));
  const mentioned = pool.filter((t) => !named.includes(t) && t.text.toLowerCase().includes(q));
  return [
    { id: "named", title: "Matching terms", terms: named },
    { id: "mentioned", title: "Mentioned in the meaning", terms: mentioned },
  ].filter((g) => g.terms.length);
}

export function GlossaryIndex() {
  const [query, setQuery] = useState("");
  const [field, setField] = useState<FieldKey | null>(null);
  const [letter, setLetter] = useState("A");
  const inputRef = useRef<HTMLInputElement>(null);
  const indexRef = useRef<HTMLDivElement>(null);
  const lettersRef = useRef<HTMLUListElement>(null);
  const loaded = useRef(false);
  const goTo = useRef<string | null>(null); // the term to open once the whole list is back
  const groups = useMemo(() => groupTerms(query, field), [query, field]);
  const total = groups.reduce((sum, g) => sum + g.terms.length, 0);
  const searching = query.trim() !== "";
  const letters = searching ? [] : groups.map((g) => g.title);

  // The search lives in the address, so a filtered list can be shared
  useEffect(() => {
    if (!loaded.current) {
      loaded.current = true;
      const params = new URLSearchParams(window.location.search);
      const key = FIELDS.find((f) => f.key === params.get("field"))?.key ?? null;
      const q = params.get("q") ?? "";
      if (q || key) {
        setQuery(q);
        setField(key);
      }
      return;
    }
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (field) params.set("field", field);
    const search = params.size ? `?${params}` : "";
    if (search === window.location.search) return;
    const id = goTo.current;
    goTo.current = null;
    window.history.replaceState(null, "", `${window.location.pathname}${search}${id ? `#${id}` : ""}`);
    const term = id && document.getElementById(id);
    if (term) {
      term.scrollIntoView({ behavior: "instant" });
      term.querySelector<HTMLElement>("h3 a")?.focus({ preventScroll: true });
      return;
    }
    // A new list starts at its top, wherever the last one was left
    const index = indexRef.current;
    if (index && index.getBoundingClientRect().top < 0) index.scrollIntoView({ behavior: "instant" });
  }, [query, field]);

  // "/" jumps to the search, unless someone is typing
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The letter being read: the last one whose heading has passed the upper part of the screen
  useEffect(() => {
    if (searching) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      let current = groups[0]?.title ?? "A";
      for (const g of groups) {
        const top = document.getElementById(g.id)?.getBoundingClientRect().top;
        if (top === undefined || top > window.innerHeight * 0.4) break;
        current = g.title;
      }
      setLetter(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [groups, searching]);

  // On a phone the alphabet is one long strip: keep the current letter in it
  useEffect(() => {
    const strip = lettersRef.current;
    const item = strip?.querySelector("[aria-current]")?.parentElement;
    if (strip && item) strip.scrollTo({ left: item.offsetLeft - (strip.clientWidth - item.offsetWidth) / 2, behavior: "smooth" });
  }, [letter]);

  const clear = () => {
    setQuery("");
    setField(null);
  };
  /** A related term may be filtered out, so bring the whole list back, then go there (in the effect above). */
  const reveal = (e: React.MouseEvent, id: string) => {
    if (document.getElementById(id)) return;
    e.preventDefault();
    e.stopPropagation(); // Lenis follows anchor clicks by itself, and this term isn’t on the page yet
    goTo.current = id;
    clear();
  };

  return (
    <div ref={indexRef} className="d-in g-index">
      <div className="g-tools" role="search">
        <div className="g-search">
          <Search aria-hidden />
          <input
            ref={inputRef}
            type="search"
            name="q"
            autoComplete="off"
            spellCheck={false}
            aria-label="Search the glossary"
            placeholder="Search terms, e.g. upsert, median, overfitting"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          />
          {query ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
            >
              <X aria-hidden />
            </button>
          ) : (
            <kbd aria-hidden>/</kbd>
          )}
        </div>
        <div className="d-views g-fields" role="group" aria-label="Show terms from">
          <button type="button" aria-pressed={!field} onClick={() => setField(null)}>
            All <small>{TERMS.length}</small>
          </button>
          {FIELDS.map(({ key, name }) => (
            <button key={key} type="button" aria-pressed={field === key} onClick={() => setField(key)}>
              {name} <small>{COUNTS[key]}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="g-rail">
        <DotLetter letter={searching ? query.trim()[0].toUpperCase() : letter} />
        <nav aria-label="Jump to a letter">
          <ul ref={lettersRef}>
            {ALPHABET.map((l) => (
              <li key={l}>
                {letters.includes(l) ? (
                  <a href={`#letter-${l}`} aria-current={l === letter ? "true" : undefined}>
                    {l}
                  </a>
                ) : (
                  <span aria-hidden>{l}</span>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <div className="g-list">
        <p className={searching ? "g-count" : "sr-only"} role="status">
          {total === 1 ? "1 term" : `${total} terms`}
          {searching && ` for “${query.trim()}”`}
        </p>
        {groups.map(({ id, title, terms }) => (
          <section key={id} aria-labelledby={id}>
            <h2 id={id} className={searching ? "g-title" : "g-letter"}>
              {title}
            </h2>
            {terms.map((term) => (
              <article key={term.id} id={term.id} className="g-term">
                <header>
                  <h3>
                    <a href={`#${term.id}`}>{term.name}</a>
                  </h3>
                  {term.aka && <p>{term.aka}</p>}
                  <p className="g-term__fields">{term.fields.map((f) => FIELD_NAMES[f]).join(", ")}</p>
                </header>
                <div>
                  <p>{term.text}</p>
                  <p className="g-see">
                    <span>See also</span>
                    {term.see.map((name) => (
                      <a key={name} href={`#${slug(name)}`} onClick={(e) => reveal(e, slug(name))}>
                        {name}
                      </a>
                    ))}
                  </p>
                  {term.more && (
                    <Link href={term.more.href} className="s-link g-more">
                      {term.more.label}
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </section>
        ))}
        {total === 0 && (
          <div className="g-empty">
            <h2>No terms match “{query.trim()}”{field && ` in ${FIELD_NAMES[field].toLowerCase()}`}</h2>
            <p>Try a shorter word, or look through the whole list.</p>
            <button type="button" className="d-btn" onClick={clear}>
              Show all terms
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
