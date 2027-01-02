"use client";

import { ArrowRight, ArrowUp, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { LogoMark } from "@/components/layout/logo";
import { allows, onConsentChange } from "@/lib/consent";

import "./enquiry-widget.css";

/**
 * "Ask Vyuham": a chat in the corner of every marketing page. Questions go to POST /api/enquiry, which
 * answers from the site's docs, blog and plans (backend/app/enquiry.py) and links the pages it used.
 * When the visitor wants a person, the chat offers the pilot form inline; it posts to /api/pilot-requests,
 * the same endpoint and staff email as the rest of the site.
 * With the visitor's consent the conversation is kept for the browser tab (sessionStorage) so it survives page changes.
 */

type Source = { title: string; url: string };
type Msg =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; sources?: Source[]; followups?: string[]; handoff?: boolean };

const STORE_KEY = "vyuham:ask";
const STARTERS = [
  "Can I connect my PostgreSQL database?",
  "What does the Pro plan include?",
  "Can I run Vyuham on my own server?",
  "Is there a free plan?",
];

function load(): Msg[] {
  try {
    if (!allows("functional")) return [];
    const raw = sessionStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Msg[]) : [];
  } catch {
    return [];
  }
}

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    /* not JSON */
  }
  if (res.status === 429) return "That's a lot of questions in a short time. Wait a few minutes and ask again.";
  return "Ask Vyuham can't answer right now. Try again in a minute.";
}

/** What the button never covers: controls, prices, and the homepage's logo row. */
const KEEP_CLEAR = "button, input, select, textarea, .s-btn, .d-btn, .p-price, .d-logos";
const PILL = 212, ICON = 48, GAP = 8;

/** Whether a button this wide, in its corner, would sit on one of those. */
function covers(right: number, bottom: number, width: number) {
  for (let x = right - width - GAP; x <= right; x += (width + GAP) / Math.ceil(width / 24))
    for (let y = bottom - ICON - GAP; y <= bottom; y += (ICON + GAP) / 3)
      if (document.elementsFromPoint(x, y).some((el) => !el.closest(".ask, .consent") && el.closest(KEEP_CLEAR))) return true;
  return false;
}

export function EnquiryWidget() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [fresh, setFresh] = useState(-1); // index of the answer that just arrived; only it animates in
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [mac, setMac] = useState(true);
  const [away, setAway] = useState(false); // scrolling down: the button shrinks to its icon, and on a phone steps aside (enquiry-widget.css)
  const [room, setRoom] = useState<"pill" | "icon" | "none">("pill"); // how much of the button fits without covering anything
  const path = usePathname();
  const root = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    setMsgs(load());
    setMac(/mac|iphone|ipad/i.test(navigator.userAgent));
  }, []);
  // Kept only if the visitor allows functional storage (the cookie settings), and deleted as soon as they stop allowing it.
  useEffect(() => {
    const keep = () => {
      try {
        if (allows("functional")) sessionStorage.setItem(STORE_KEY, JSON.stringify(msgs.slice(-30)));
        else sessionStorage.removeItem(STORE_KEY);
      } catch {
        /* private mode: the chat still works, it just won't survive a page change */
      }
    };
    keep();
    return onConsentChange(keep);
  }, [msgs]);
  useEffect(() => {
    let last = window.scrollY;
    let still: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      const y = window.scrollY;
      clearTimeout(still);
      still = setTimeout(() => setAway(false), 400); // back once the page stands still
      if (Math.abs(y - last) < 8) return;
      setAway(y > last && y > 120);
      last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(still);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  useEffect(() => {
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const at = root.current?.getBoundingClientRect();
        if (at) setRoom(covers(at.right, at.bottom, ICON) ? "none" : covers(at.right, at.bottom, PILL) ? "icon" : "pill");
      });
    };
    const grown = new ResizeObserver(look); // content that arrives late, and the window's own size
    grown.observe(document.body);
    window.addEventListener("scroll", look, { passive: true });
    window.addEventListener("resize", look);
    const stop = onConsentChange(look); // the banner lifts the button
    return () => {
      cancelAnimationFrame(frame);
      grown.disconnect();
      window.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
      stop();
    };
  }, [path]);
  // ⌘K / Ctrl+K opens and closes the chat from anywhere on the site.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    // On the document, not the panel: focus can fall to <body> when a button inside the panel unmounts.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        launcher.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy, form]);

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: q }];
    setMsgs(next);
    setDraft("");
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/enquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next.slice(-8).map((m) => ({ role: m.role, content: m.content })) }),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      const data = (await res.json()) as { answer: string; sources: Source[]; followups: string[]; handoff: boolean };
      setFresh(next.length);
      setMsgs([...next, { role: "assistant", content: data.answer, sources: data.sources, followups: data.followups, handoff: data.handoff }]);
    } catch {
      setError("Couldn't reach Vyuham. Check your connection and try again.");
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  const last = msgs[msgs.length - 1];
  const followups = last?.role === "assistant" && !busy ? (last.followups ?? []) : [];
  const offerForm = !form && last?.role === "assistant" && last.handoff;
  const questions = msgs.filter((m) => m.role === "user").map((m) => m.content);
  const shortcut = mac ? "⌘K" : "Ctrl K";

  return (
    <div ref={root} className="ask" data-open={open || undefined} data-away={away || undefined} data-room={room}>
      {open && (
        <section className="ask__panel" role="dialog" aria-labelledby={titleId}>
          <header className="ask__head">
            <span className="ask__mark" aria-hidden><LogoMark className="size-5" /></span>
            <div className="ask__head-text">
              <p className="ask__title" id={titleId}>Ask Vyuham</p>
              <p className="ask__status"><span className="ask__pip" aria-hidden /> Grounded in our docs</p>
            </div>
            <div className="ask__head-actions">
              {!form && (
                <button type="button" className="ask__text-btn" onClick={() => setForm(true)}>
                  Talk to the team
                </button>
              )}
              <button type="button" className="ask__icon-btn" onClick={close} aria-label="Close Ask Vyuham">
                <X size={16} aria-hidden />
              </button>
            </div>
          </header>

          <div className="ask__log" ref={log} data-lenis-prevent aria-live="polite" aria-busy={busy}>
            {msgs.length === 0 && (
              <div className="ask__intro">
                <p className="ask__greeting">
                  What do you want to know?
                  <span> Ask what Vyuham connects to, what it costs, or how pipelines work. Every answer links the page it came from.</span>
                </p>
                <p className="ask__label">Start with</p>
                <ol className="ask__starters">
                  {STARTERS.map((s, i) => (
                    <li key={s} style={{ "--i": i } as React.CSSProperties}>
                      <button type="button" onClick={() => ask(s)}>
                        <span className="ask__idx" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
                        <span className="ask__starter-text">{s}</span>
                        <ArrowRight size={14} className="ask__go" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {msgs.map((m, i) =>
              m.role === "user" ? (
                <p key={i} className="ask__q">{m.content}</p>
              ) : (
                <div key={i} className="ask__a" data-fresh={i === fresh || undefined}>
                  <span className="ask__avatar" aria-hidden><LogoMark className="size-3.5" /></span>
                  <div className="ask__a-body">
                    <p className="ask__a-text">
                      {i === fresh ? <Reveal text={m.content} /> : m.content}
                    </p>
                    {!!m.sources?.length && (
                      <div className="ask__sources">
                        <p className="ask__label">Sources</p>
                        <ol>
                          {m.sources.map((s, n) => (
                            <li key={s.url}>
                              <Link href={s.url} className="ask__source">
                                <span className="ask__cite" aria-hidden>{n + 1}</span>
                                <span className="ask__source-title">{s.title}</span>
                                <span className="ask__source-path">{s.url}</span>
                              </Link>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                </div>
              ),
            )}

            {busy && (
              <div className="ask__a ask__a--thinking" role="status">
                <span className="ask__avatar ask__avatar--live" aria-hidden><LogoMark className="size-3.5" /></span>
                <div className="ask__a-body">
                  <p className="ask__reading">Reading the docs</p>
                  <span className="ask__skel" /><span className="ask__skel" /><span className="ask__skel ask__skel--short" />
                </div>
              </div>
            )}
            {error && <p className="ask__error" role="alert">{error}</p>}

            {offerForm && (
              <div className="ask__offer">
                <p>Want to go through this with someone from the team? Leave your details and we&apos;ll email you.</p>
                <button type="button" className="ask__primary" onClick={() => setForm(true)}>Request a pilot</button>
              </div>
            )}
            {form && <PilotForm questions={questions} onCancel={() => setForm(false)} />}

            {followups.length > 0 && !form && (
              <div className="ask__followups">
                {followups.map((f, n) => (
                  <button key={f} type="button" onClick={() => ask(f)} style={{ "--i": n } as React.CSSProperties}>{f}</button>
                ))}
              </div>
            )}
          </div>

          <form
            className="ask__composer"
            onSubmit={(e) => {
              e.preventDefault();
              ask(draft);
            }}
          >
            <label htmlFor={`${titleId}-q`} className="sr-only">Your question</label>
            <textarea
              id={`${titleId}-q`}
              ref={input}
              rows={1}
              maxLength={1000}
              value={draft}
              placeholder="Ask about connectors, pipelines, pricing…"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(draft);
                }
              }}
            />
            <div className="ask__composer-bar">
              <span className="ask__hint" aria-hidden><kbd>↵</kbd> send <kbd>⇧↵</kbd> new line</span>
              <button type="submit" className="ask__send" disabled={busy || !draft.trim()} aria-label="Send question">
                <ArrowUp size={16} aria-hidden />
              </button>
            </div>
          </form>
          <p className="ask__note">Answers can be wrong; the linked pages are the source. Don&apos;t share passwords here.</p>
        </section>
      )}

      <button
        ref={launcher}
        type="button"
        className="ask__launcher"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="ask__launcher-mark" aria-hidden><LogoMark className="size-4" /></span>
        <span className="ask__name">{open ? "Close" : "Ask Vyuham"}</span>
        <kbd className="ask__kbd" aria-hidden>{shortcut}</kbd>
      </button>
    </div>
  );
}

/** The newest answer arrives word by word (a short stagger, capped so long answers don't drag). */
function Reveal({ text }: { text: string }) {
  const parts = text.split(/(\s+)/);
  let w = 0;
  return (
    <span>
      {parts.map((p, i) => {
        if (/^\s+$/.test(p)) return p;
        const delay = Math.min(w++, 60) * 14;
        return <span key={i} className="ask__w" style={{ animationDelay: `${delay}ms` }}>{p}</span>;
      })}
    </span>
  );
}

const DATABASES = [
  ["postgres", "PostgreSQL"],
  ["mysql", "MySQL"],
  ["other", "Something else"],
] as const;
const TEAM_SIZES = ["1-10", "11-50", "51-200", "200+"] as const;

function PilotForm({ questions, onCancel }: { questions: string[]; onCancel: () => void }) {
  const id = useId();
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState({ name: "", email: "" });
  const prefill = questions.length ? `From the website chat:\n${questions.slice(-5).map((q) => `- ${q}`).join("\n")}` : "";

  if (state === "sent") {
    return (
      <div className="ask__offer" role="status">
        <p>Thanks, {sentTo.name}. Your request is with the team, and we&apos;ll reply to {sentTo.email}.</p>
      </div>
    );
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = Object.fromEntries(f.entries()) as Record<string, string>;
    setError(null);
    setState("sending");
    try {
      const res = await fetch("/api/pilot-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(res.status === 422 ? "Check the fields: a work email, and a sentence or two about what you need." : await readError(res));
        setState("idle");
        return;
      }
      setSentTo({ name: body.name, email: body.email });
      setState("sent");
    } catch {
      setError("Couldn't reach Vyuham. Check your connection and try again.");
      setState("idle");
    }
  }

  return (
    <form className="ask__form" onSubmit={submit}>
      <p className="ask__form-title">Request a pilot</p>
      <div className="ask__field">
        <label htmlFor={`${id}-name`}>Name</label>
        <input id={`${id}-name`} name="name" required maxLength={120} autoComplete="name" />
      </div>
      <div className="ask__field">
        <label htmlFor={`${id}-email`}>Work email</label>
        <input id={`${id}-email`} name="email" type="email" required maxLength={254} autoComplete="email" />
      </div>
      <div className="ask__field">
        <label htmlFor={`${id}-company`}>Company</label>
        <input id={`${id}-company`} name="company" required maxLength={160} autoComplete="organization" />
      </div>
      <div className="ask__row">
        <div className="ask__field">
          <label htmlFor={`${id}-db`}>Database</label>
          <select id={`${id}-db`} name="database" defaultValue="postgres">
            {DATABASES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div className="ask__field">
          <label htmlFor={`${id}-team`}>Team size</label>
          <select id={`${id}-team`} name="team_size" defaultValue="1-10">
            {TEAM_SIZES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </div>
      <div className="ask__field">
        <label htmlFor={`${id}-need`}>What do you need?</label>
        <textarea id={`${id}-need`} name="need" required minLength={10} maxLength={1000} rows={4} defaultValue={prefill} />
      </div>
      {/* Honeypot: hidden from people and screen readers, so only bots fill it in. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="ask__hp" />
      {error && <p className="ask__error" role="alert">{error}</p>}
      <div className="ask__form-actions">
        <button type="submit" className="ask__primary" disabled={state === "sending"}>
          {state === "sending" ? "Sending…" : "Send request"}
        </button>
        <button type="button" className="ask__text-btn" onClick={onCancel}>Back to questions</button>
      </div>
    </form>
  );
}
