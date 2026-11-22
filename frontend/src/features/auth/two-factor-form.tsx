"use client";

import Link from "next/link";
import { useState } from "react";

import { ApiError } from "@/lib/api/client";

import { AuthField, FormError, SubmitButton, textLink } from "./fields";
import { useVerifyTwoFactor } from "./hooks";

/** Second sign-in step after email + password, for accounts with two-factor on. */
export function TwoFactorForm() {
  const verify = useVerifyTwoFactor();
  const [backup, setBackup] = useState(false);
  const [code, setCode] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const cleaned = backup ? code.trim() : code.replace(/\D/g, "");
  const ready = backup ? cleaned.length >= 8 : cleaned.length === 6;
  const error = verify.error instanceof ApiError ? verify.error.message : verify.error ? "Something went wrong. Please try again." : undefined;

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) verify.mutate({ code: cleaned, backup, trustDevice });
        }}
        className="flex flex-col gap-4"
        noValidate
      >
        <AuthField
          key={backup ? "backup" : "totp"}
          id="code"
          label={backup ? "Backup code" : "6-digit code"}
          placeholder={backup ? "One of your saved backup codes" : "123456"}
          inputMode={backup ? "text" : "numeric"}
          autoComplete="one-time-code"
          maxLength={backup ? 32 : 7}
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <label htmlFor="trust" className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-relaxed text-muted">
          <input id="trust" type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--primary)]" checked={trustDevice} onChange={(e) => setTrustDevice(e.target.checked)} />
          <span>Don&apos;t ask again on this device for 30 days</span>
        </label>
        <FormError message={error} />
        <SubmitButton ready={ready} pending={verify.isPending || verify.isSuccess}>
          Verify and log in
        </SubmitButton>
      </form>
      <p className="text-center text-sm text-muted">
        <button type="button" className={textLink} onClick={() => (setBackup(!backup), setCode(""), verify.reset())}>
          {backup ? "Use your authenticator app instead" : "Lost your phone? Use a backup code"}
        </button>
      </p>
      <p className="text-center text-sm text-muted">
        <Link href="/login" className={textLink}>
          Back to log in
        </Link>
      </p>
    </div>
  );
}
