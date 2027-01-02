"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/layout/logo";
import { emailProblem, INTERESTS, problemOf, sourceOf } from "@/features/waitlist/model";

import "./waitlist.css";

const OFFLINE = "Couldn't reach Vyuham. Check your connection and try again.";
const step = (i: number) => ({ "--i": i }) as CSSProperties;

/** The page around the waitlist's headline: the name on top, the rest centred over the horizon. */
export function WaitlistFrame({ short, children }: { short?: boolean; children: ReactNode }) {
  return (
    <div className={`wl${short ? " wl--short" : ""}`}>
      <Link href="/" aria-label="Vyuham home" className="wl__logo">
        <LogoMark className="size-7" /> Vyuham
      </Link>
      <main id="content">{children}</main>
    </div>
  );
}

/** A result takes the place of what had the focus, so the focus moves to it and it is read out. */
function Done({ children }: { children: ReactNode }) {
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <p ref={box} role="status" tabIndex={-1} className="wl__done">
      {children}
    </p>
  );
}

const post = (path: string, body: object) => fetch(`/api/waitlist${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export function WaitlistForm() {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<{ text: string; email: boolean } | null>(null);
  const email = useRef<HTMLInputElement>(null);

  if (state === "done") return <Done>You&apos;re on the list! We&apos;ll notify you when Vyuham early access becomes available.</Done>;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const problem = emailProblem(text("email"));
    setError(problem ? { text: problem, email: true } : null);
    if (problem) return email.current?.focus();
    setState("sending");
    try {
      const res = await post("", {
        ...Object.fromEntries(["email", "full_name", "company_name", "job_role", "website"].map((name) => [name, text(name)])),
        interests: form.getAll("interests"),
        source: sourceOf(window.location.search),
      });
      if (res.ok) return setState("done");
      setError({ text: await problemOf(res), email: res.status === 422 });
    } catch {
      setError({ text: OFFLINE, email: false });
    }
    setState("idle");
  }

  return (
    <form className="wl__form wl__rise" style={step(4)} onSubmit={submit} noValidate>
      <div className="wl__row">
        <input ref={email} type="email" name="email" autoComplete="email" maxLength={254} placeholder="you@company.com" aria-label="Email address" aria-describedby="wl-error" aria-invalid={error?.email || undefined} />
        <button type="submit" className="s-btn s-btn--primary" disabled={state === "sending"}>
          {state === "sending" ? "Joining…" : "Join the Waitlist"}
        </button>
      </div>
      <p id="wl-error" role="alert" className="wl__error">
        {error?.text}
      </p>
      <details className="wl__more">
        <summary>
          Tell us more (optional) <ChevronDown aria-hidden />
        </summary>
        <div className="wl__fields">
          <label>
            Full name
            <input type="text" name="full_name" autoComplete="name" maxLength={120} />
          </label>
          <label>
            Company name
            <input type="text" name="company_name" autoComplete="organization" maxLength={160} />
          </label>
          <label className="wl__wide">
            Job role
            <input type="text" name="job_role" autoComplete="organization-title" maxLength={120} />
          </label>
          <fieldset className="wl__chips wl__wide">
            <legend>Areas of interest</legend>
            {INTERESTS.map(([value, label]) => (
              <label key={value}>
                <input type="checkbox" name="interests" value={value} />
                {label}
              </label>
            ))}
          </fieldset>
        </div>
      </details>
      {/* Honeypot: hidden from people and screen readers, so only bots fill it in. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="wl__trap" />
    </form>
  );
}

/**
 * What a link in our emails leads to. The person presses the button: mail programs open links on their own to check
 * them, and that must not confirm or unsubscribe anybody.
 */
export function WaitlistLinkAction({ action, label, working, done }: { action: "confirm" | "unsubscribe"; label: string; working: string; done: string }) {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  if (state === "done") return <Done>{done}</Done>;

  async function run() {
    setState("sending");
    setError("");
    try {
      const res = await post(`/${action}`, { token: new URLSearchParams(window.location.search).get("token") ?? "" });
      if (res.ok) return setState("done");
      setError(await problemOf(res));
    } catch {
      setError(OFFLINE);
    }
    setState("idle");
  }

  return (
    <div className="wl__action">
      <button type="button" className="s-btn s-btn--primary" disabled={state === "sending"} onClick={run}>
        {state === "sending" ? working : label}
      </button>
      <p role="alert" className="wl__error">
        {error}
      </p>
    </div>
  );
}
