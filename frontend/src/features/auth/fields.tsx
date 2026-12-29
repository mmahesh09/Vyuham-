"use client";

import { Check, Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useState, type InputHTMLAttributes, type ReactNode, type Ref } from "react";

import { cn } from "@/lib/utils";

type AuthFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  id: string;
  label: string;
  error?: string;
  /** Help shown under the field and read out with it, e.g. the password rules. */
  hint?: ReactNode;
  /** Rendered at the end of the label row, e.g. "Forgot password?". */
  aside?: ReactNode;
  ref?: Ref<HTMLInputElement>;
};

const inputClass =
  "h-11 w-full rounded-lg border border-line-strong bg-surface px-3.5 text-[15px] text-text placeholder:text-faint transition-[border-color,box-shadow] duration-200 hover:border-line-strong focus:border-primary focus:outline-none focus:ring-4 focus:ring-primary/15";

export function AuthField({ id, label, error, hint, aside, type, className, ...props }: AuthFieldProps) {
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-text">
          {label}
        </label>
        {aside}
      </div>
      <div className="relative">
        <input
          id={id}
          type={isPassword && shown ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={[error && errorId, hint && hintId].filter(Boolean).join(" ") || undefined}
          className={cn(inputClass, isPassword && "pr-12", error && "border-accent", className)}
          {...props}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((s) => !s)}
            aria-label="Show password"
            aria-pressed={shown}
            className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-lg text-faint hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-highlight"
          >
            {shown ? <EyeOff className="size-[18px]" strokeWidth={1.8} aria-hidden /> : <Eye className="size-[18px]" strokeWidth={1.8} aria-hidden />}
          </button>
        )}
      </div>
      {error && (
        <p id={errorId} className="text-[13px] text-accent">
          {error}
        </p>
      )}
      {hint && (
        <div id={hintId} className="text-[13px] leading-normal text-muted">
          {hint}
        </div>
      )}
    </div>
  );
}

/** The rules a new password must meet, as in schemas.ts and src/lib/auth.ts. The first ticks as you type; the server checks the second. */
export function PasswordRules({ password }: { password: string }) {
  const met = password.length >= 8 && password.length <= 72;
  return (
    <>
      <span className={cn("inline-flex items-center gap-1.5 transition-colors", met && "text-success")}>
        {met && <Check className="size-3.5" aria-hidden />}
        8 to 72 characters.
      </span>{" "}
      We refuse passwords found in known data breaches.
    </>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-lg border border-accent/60 bg-accent/10 px-3 py-2.5 text-sm text-text">
      {message}
    </p>
  );
}

export function FormNotice({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-lg border border-line bg-surface px-3 py-2.5 text-sm text-muted">
      {children}
    </p>
  );
}

/** Full-width submit button. `pending` disables it and can say what is happening; `ready={false}` keeps it quiet until there is something to send. */
export function SubmitButton({ ready = true, pending, children }: { ready?: boolean; pending: boolean | string; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={Boolean(pending)}
      aria-busy={Boolean(pending)}
      className={cn(
        "mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-lg text-[15px] font-medium transition-[background-color,color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight disabled:cursor-wait",
        ready
          ? "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),white_10%)] disabled:opacity-70"
          : "bg-surface text-faint hover:bg-surface-2 hover:text-muted",
      )}
    >
      {pending && <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />}
      <span aria-live="polite">{pending ? (typeof pending === "string" ? pending : "Please wait…") : children}</span>
    </button>
  );
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-4 text-[13px] text-faint" role="separator" aria-label="or with email">
      <span className="h-px flex-1 bg-line" />
      or with email
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

export const textLink = "font-medium text-highlight underline decoration-highlight/40 underline-offset-4 hover:decoration-highlight";
