"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Copy, Fingerprint, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import QRCode from "react-qr-code";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

type Result<T> = Promise<{ data: T | null; error: { message?: string; code?: string } | null }>;

const FRIENDLY: Record<string, string> = {
  INVALID_PASSWORD: "Your password isn't right.",
  INVALID_CODE: "That code didn't work. Check the time on your phone and try the newest code.",
  REGISTRATION_CANCELLED: "Adding the passkey was cancelled.",
  PREVIOUSLY_REGISTERED: "This device already has a passkey for your account.",
};

async function unwrap<T>(call: Result<T>): Promise<T> {
  const { data, error } = await call;
  if (error) throw new Error((error.code && FRIENDLY[error.code]) || error.message || "Something went wrong.");
  return data as T;
}

function BackupCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line p-3">
      <p className="text-[13px] text-muted">
        Save these backup codes somewhere safe. Each one works once if you lose your phone. They won&apos;t be shown again.
      </p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-[13px]">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => setCopied(true), () => {})}
      >
        <Copy /> {copied ? "Copied" : "Copy codes"}
      </Button>
    </div>
  );
}

type Step = { kind: "idle" } | { kind: "password"; action: "enable" | "disable" | "codes" } | { kind: "scan"; uri: string; codes: string[] } | { kind: "codes"; codes: string[] };

/** Authenticator-app codes as a second step after the password. */
export function TwoFactorCard() {
  const session = authClient.useSession();
  const enabled = Boolean(session.data?.user.twoFactorEnabled);
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");

  const submitPassword = useMutation({
    mutationFn: async (action: "enable" | "disable" | "codes") => {
      if (action === "enable") {
        const res = await unwrap(authClient.twoFactor.enable({ password, method: "totp" }));
        if (res.method !== "totp") throw new Error("Couldn't start authenticator setup.");
        return setStep({ kind: "scan", uri: res.totpURI, codes: res.backupCodes });
      }
      if (action === "disable") {
        await unwrap(authClient.twoFactor.disable({ password }));
        return setStep({ kind: "idle" });
      }
      const res = await unwrap(authClient.twoFactor.generateBackupCodes({ password }));
      setStep({ kind: "codes", codes: res.backupCodes });
    },
    onSuccess: () => setPassword(""),
  });
  const confirm = useMutation({
    mutationFn: () => unwrap(authClient.twoFactor.verifyTotp({ code: code.replace(/\D/g, "") })),
    onSuccess: () => {
      setCode("");
      if (step.kind === "scan") setStep({ kind: "codes", codes: step.codes });
    },
  });
  const ask = (action: "enable" | "disable" | "codes") => (submitPassword.reset(), setPassword(""), setStep({ kind: "password", action }));

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <ShieldCheck className="size-4 text-highlight" aria-hidden /> Two-factor sign-in
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${enabled ? "bg-highlight/10 text-highlight" : "bg-surface-2 text-muted"}`}>{enabled ? "On" : "Off"}</span>
      </h3>
      <p className="text-[13px] text-muted">
        After your password, we&apos;ll ask for a 6-digit code from an authenticator app (Google Authenticator, 1Password, Authy…). Applies when you log in with
        email and password.
      </p>

      {step.kind === "idle" && (
        <div className="flex flex-wrap gap-2">
          {enabled ? (
            <>
              <Button variant="outline" onClick={() => ask("codes")}>New backup codes</Button>
              <Button variant="outline" className="text-accent" onClick={() => ask("disable")}>Turn off</Button>
            </>
          ) : (
            <Button variant="outline" className="self-start" onClick={() => ask("enable")}>Turn on two-factor</Button>
          )}
        </div>
      )}

      {step.kind === "password" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            submitPassword.mutate(step.action);
          }}
        >
          <Field>
            <FieldLabel htmlFor="tf-password">Confirm your password</FieldLabel>
            <Input id="tf-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" disabled={!password || submitPassword.isPending}>
              {submitPassword.isPending ? "Checking…" : step.action === "disable" ? "Turn off two-factor" : "Continue"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep({ kind: "idle" })}>Cancel</Button>
          </div>
          {submitPassword.error && <p role="alert" className="text-[13px] text-accent">{submitPassword.error.message}</p>}
          <p className="text-xs text-faint">Signed in with Google or Apple only? Set a password first with “Forgot password” on the login page.</p>
        </form>
      )}

      {step.kind === "scan" && (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            confirm.mutate();
          }}
        >
          <p className="text-[13px] text-muted">Scan this with your authenticator app, then enter the code it shows.</p>
          <div className="self-start rounded-md bg-white p-3">
            <QRCode value={step.uri} size={160} aria-label="QR code for your authenticator app" />
          </div>
          <details className="text-xs text-faint">
            <summary className="cursor-pointer">Can&apos;t scan? Enter the key by hand</summary>
            <code className="mt-1 block break-all">{new URL(step.uri).searchParams.get("secret")}</code>
          </details>
          <Field>
            <FieldLabel htmlFor="tf-code">6-digit code</FieldLabel>
            <Input id="tf-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className="max-w-40" autoFocus />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" disabled={code.replace(/\D/g, "").length !== 6 || confirm.isPending}>
              {confirm.isPending ? "Checking…" : "Turn on"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setStep({ kind: "idle" })}>Cancel</Button>
          </div>
          {confirm.error && <p role="alert" className="text-[13px] text-accent">{confirm.error.message}</p>}
        </form>
      )}

      {step.kind === "codes" && (
        <>
          <BackupCodes codes={step.codes} />
          <Button variant="outline" className="self-start" onClick={() => setStep({ kind: "idle" })}>I&apos;ve saved them</Button>
        </>
      )}
    </div>
  );
}

type Passkey = { id: string; name?: string | null; createdAt?: Date | string | null; deviceType: string };
const passkeyKeys = { all: ["auth", "passkeys"] as const };

/** Sign in with Face ID, Touch ID, Windows Hello or a security key instead of a password. */
export function PasskeysCard() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const supported = typeof window !== "undefined" && Boolean(window.PublicKeyCredential);
  const list = useQuery({ queryKey: passkeyKeys.all, queryFn: () => unwrap<Passkey[]>(authClient.passkey.listUserPasskeys()) });
  const refresh = () => qc.invalidateQueries({ queryKey: passkeyKeys.all });
  const add = useMutation({
    mutationFn: () => unwrap(authClient.passkey.addPasskey({ name: name.trim() || undefined })),
    onSuccess: () => setName(""),
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => unwrap(authClient.passkey.deletePasskey({ id })), onSettled: refresh });
  const error = list.error ?? add.error ?? remove.error;

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <Fingerprint className="size-4 text-highlight" aria-hidden /> Passkeys
      </h3>
      <p className="text-[13px] text-muted">Log in with your fingerprint, face or device PIN instead of a password. Nothing secret leaves your device.</p>
      {(list.data?.length ?? 0) > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {list.data!.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
              <Fingerprint className="size-4 shrink-0 text-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{p.name || "Passkey"}</p>
                <p className="truncate text-xs text-faint">
                  {[p.deviceType === "multiDevice" ? "Synced across your devices" : "This device only", p.createdAt && `added ${formatDistanceToNow(new Date(p.createdAt), { addSuffix: true })}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <Button size="sm" variant="ghost" aria-label={`Remove ${p.name || "passkey"}`} disabled={remove.isPending && remove.variables === p.id} onClick={() => remove.mutate(p.id)}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {supported ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field className="max-w-64">
            <FieldLabel htmlFor="pk-name">Name (optional)</FieldLabel>
            <Input id="pk-name" placeholder="e.g. Work laptop" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" variant="outline" disabled={add.isPending}>
            {add.isPending ? "Waiting for your device…" : "Add a passkey"}
          </Button>
        </form>
      ) : (
        <p className="text-xs text-faint">This browser doesn&apos;t support passkeys.</p>
      )}
      {error && <p role="alert" className="text-[13px] text-accent">{error.message}</p>}
    </div>
  );
}
