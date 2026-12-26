"use client";

import Link from "next/link";
import { useState } from "react";

import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";

import { DATABASES, TEAM_SIZES } from "./options";

const CONTROL = "h-11 text-[16px]";
const SELECT = "w-full [&_select]:h-11 [&_select]:text-[16px]";

async function readError(res: Response): Promise<string> {
  if (res.status === 429) return "You've sent several messages in the last hour. Wait a while before sending another.";
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") return body.detail;
  } catch {
    /* not JSON */
  }
  if (res.status === 422) return "Check the fields: a work email, and a sentence or two about what you need.";
  return "Your message didn't go through. Try again in a minute.";
}

/**
 * The contact form on /contact: no sign-in. It posts to /api/pilot-requests, the same endpoint as the form in the
 * "Ask Vyuham" chat, which stores the request and emails the support staff (backend/app/routers/pilots.py).
 */
export function ContactForm() {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState("");

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    setError(null);
    setState("sending");
    try {
      const res = await fetch("/api/pilot-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(await readError(res));
        setState("idle");
        return;
      }
      setSentTo(body.email);
      setState("sent");
    } catch {
      setError("Couldn't reach Vyuham. Check your connection and try again.");
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <div className="s-one" role="status">
        <div className="s-stack-2xs">
          <p className="s-item">Thanks, your message is with the team.</p>
          <p className="s-body">We&apos;ll reply to {sentTo}.</p>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="s-one" aria-label="Contact the team">
      <Field>
        <FieldLabel htmlFor="contact-name">Name</FieldLabel>
        <Input id="contact-name" name="name" required maxLength={120} autoComplete="name" className={CONTROL} />
      </Field>
      <Field>
        <FieldLabel htmlFor="contact-email">Work email</FieldLabel>
        <Input id="contact-email" name="email" type="email" required maxLength={254} autoComplete="email" className={CONTROL} />
      </Field>
      <Field>
        <FieldLabel htmlFor="contact-company">Company</FieldLabel>
        <Input id="contact-company" name="company" required maxLength={160} autoComplete="organization" className={CONTROL} />
      </Field>
      <div className="grid gap-[var(--space-lg)] sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="contact-database">Main database</FieldLabel>
          <NativeSelect id="contact-database" name="database" required defaultValue="" className={SELECT}>
            <NativeSelectOption value="" disabled>
              Choose one
            </NativeSelectOption>
            {DATABASES.map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="contact-team">Team size</FieldLabel>
          <NativeSelect id="contact-team" name="team_size" required defaultValue="" className={SELECT}>
            <NativeSelectOption value="" disabled>
              Choose one
            </NativeSelectOption>
            {TEAM_SIZES.map((size) => (
              <NativeSelectOption key={size} value={size}>
                {size}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="contact-need">What do you need?</FieldLabel>
        <Textarea id="contact-need" name="need" required minLength={10} maxLength={1000} rows={5} className="min-h-32 text-[16px]" />
      </Field>
      {/* Honeypot: hidden from people and screen readers, so only bots fill it in. */}
      <input name="website" tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px opacity-0" />
      {error && (
        <div role="alert" className="text-[15px] text-destructive">
          {error}
        </div>
      )}
      <div className="s-stack-md">
        <button type="submit" disabled={state === "sending"} className="s-btn s-btn--primary w-fit">
          {state === "sending" ? "Sending…" : "Send message"}
        </button>
        <span className="s-small">
          We use these details to reply to you. See the{" "}
          <Link href="/privacy" className="s-link">
            privacy policy
          </Link>
          .
        </span>
      </div>
    </form>
  );
}
