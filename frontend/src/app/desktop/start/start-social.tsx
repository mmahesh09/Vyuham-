"use client";

import { useEffect, useState } from "react";

import type { SocialProvider } from "@/lib/auth";
import { authClient } from "@/lib/auth-client";

import { BackToLogin, DesktopStep } from "../desktop-step";

const LABEL: Record<SocialProvider, string> = { google: "Google", apple: "Apple" };

export function StartSocial({ provider }: { provider: SocialProvider }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    authClient.signIn
      .social({ provider, callbackURL: "/desktop/handoff", errorCallbackURL: "/login" })
      .then((res) => res.error && setFailed(true), () => setFailed(true));
  }, [provider]);

  if (failed) {
    return <DesktopStep title="Couldn't open sign-in" text={`${LABEL[provider]} sign-in didn't start. Try again from the Vyuham app.`} action={<BackToLogin />} />;
  }
  return <DesktopStep title={`Opening ${LABEL[provider]}…`} text="Sign in there, and you'll be sent back to the Vyuham app." />;
}
