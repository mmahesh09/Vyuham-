"use client";

import { ArrowUp, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import "./enquiry-widget.css";

/**
 * "Ask Vyuham": a chat in the corner of every marketing page. Questions go to POST /api/enquiry, which
 * answers from the site's docs, blog and plans (backend/app/enquiry.py) and links the pages it used.
 * When the visitor wants a person, the chat offers the pilot form inline; it posts to /api/pilot-requests,
 * the same endpoint and staff email as the rest of the site.
 * The conversation is kept for the browser tab (sessionStorage) so it survives page changes.
 */

type Source = { title: string; url: string };
type Msg =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; sources?: Source[]; followups?: string[]; handoff?: boolean };

const STORE_KEY = "vyuham:ask";
const STARTERS = [
  "Can I connect my PostgreSQL database?",
  "What does the Pro plan include?",
  "How is Kaveri different from Vyuham?",
  "Is there a free plan?",
];

function load(): Msg[] {
  try {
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

export function EnquiryWidget() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => setMsgs(load()), []);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(msgs.slice(-30)));
    } catch {
      /* private mode: the chat still works, it just won't survive a page change */
    }
  }, [msgs]);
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

  return (
    <div className="ask" data-open={open || undefined}>
      {open && (
        <section className="ask__panel" role="dialog" aria-labelledby={titleId}>
          <header className="ask__head">
            <div>
              <p className="ask__eyebrow" id={titleId}>
                <span className="ask__pip" aria-hidden /> Ask Vyuham
              </p>
              <p className="ask__sub">Answers from our docs, with the pages they came from.</p>
            </div>
            <div className="ask__head-actions">
              {!form && (
                <button type="button" className="ask__text-btn" onClick={() => setForm(true)}>
                  Talk to the team
                </button>
              )}
              <button type="button" className="ask__icon-btn" onClick={close} aria-label="Close Ask Vyuham">
                <X size={18} aria-hidden />
              </button>
            </div>
          </header>

          <div className="ask__log" ref={log} data-lenis-prevent aria-live="polite" aria-busy={busy}>
            {msgs.length === 0 && (
              <div className="ask__intro">
                <p className="ask__greeting">
                  Ask what Vyuham connects to, what it costs, or how pipelines work. Every answer links the page it came from, so you can check it.
                </p>
                <ol className="ask__starters">
                  {STARTERS.map((s, i) => (
                    <li key={s}>
                      <button type="button" onClick={() => ask(s)}>
                        <span className="ask__idx" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
                        <span>{s}</span>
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
                <div key={i} className="ask__a">
                  <p className="ask__a-text">{m.content}</p>
                  {!!m.sources?.length && (
                    <ul className="ask__sources" aria-label="Sources">
                      {m.sources.map((s) => (
                        <li key={s.url}>
                          <Link href={s.url} className="ask__source">{s.title}</Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ),
            )}

            {busy && (
              <div className="ask__thinking" role="status">
                <span /><span /><span />
                <span className="sr-only">Ask Vyuham is writing an answer</span>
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
                {followups.map((f) => (
                  <button key={f} type="button" onClick={() => ask(f)}>{f}</button>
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
              placeholder="Ask a question"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(draft);
                }
              }}
            />
            <button type="submit" className="ask__send" disabled={busy || !draft.trim()} aria-label="Send question">
              <ArrowUp size={18} aria-hidden />
            </button>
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
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="ask__pip" aria-hidden />
        Ask Vyuham
      </button>
    </div>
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
