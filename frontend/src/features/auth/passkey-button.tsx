"use client";

import { Fingerprint } from "lucide-react";
import { useEffect, useState } from "react";

import { FormError } from "./fields";
import { usePasskeySignIn } from "./hooks";

/**
 * "Log in with a passkey", plus the browser's passkey suggestions on the email field (WebAuthn conditional UI),
 * which needs the field to have autocomplete="username webauthn". Rendered from the start so the form doesn't jump
 * after hydration; hidden only in the rare browser without WebAuthn.
 */
export function PasskeyButton() {
  const passkey = usePasskeySignIn();
  const autofill = usePasskeySignIn();
  const [supported, setSupported] = useState(true);
  const { mutate: startAutofill } = autofill;

  useEffect(() => {
    if (!window.PublicKeyCredential) return setSupported(false);
    // Errors here are silent: the suggestion is just dismissed when the user types a password instead.
    PublicKeyCredential.isConditionalMediationAvailable?.()
      .then((ok) => ok && startAutofill({ autoFill: true }))
      .catch(() => {});
  }, [startAutofill]);

  if (!supported) return null;
  const busy = passkey.isPending || passkey.isSuccess || autofill.isSuccess;
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => passkey.mutate(undefined)}
        disabled={busy}
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-surface text-[15px] font-medium text-text transition-[background-color,border-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight hover:border-line-strong hover:bg-surface-2 disabled:cursor-wait disabled:opacity-70"
      >
        <Fingerprint className="size-5" aria-hidden />
        {busy ? "Waiting for your passkey…" : "Log in with a passkey"}
      </button>
      <FormError message={passkey.error?.message} />
    </div>
  );
}
