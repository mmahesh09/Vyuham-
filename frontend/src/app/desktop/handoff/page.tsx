"use client";

import { useEffect, useRef, useState } from "react";

import { authClient } from "@/lib/auth-client";

import { BackToLogin, DesktopStep } from "../desktop-step";

/**
 * In the system browser, after Google/Apple sign-in: turns the browser's session into a single-use token and hands it
 * to the desktop app through a vyuham:// link. The app redeems it at /desktop/finish.
 */
export default function DesktopHandoff() {
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const started = useRef(false); // React runs effects twice in development; mint one token, not two.

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    authClient.oneTimeToken.generate().then(
      ({ data, error }) => {
        if (error || !data?.token) return setFailed(true);
        const url = `vyuham://auth?token=${encodeURIComponent(data.token)}`;
        setLink(url);
        window.location.href = url;
      },
      () => setFailed(true),
    );
  }, []);

  if (failed) {
    return <DesktopStep title="You're not signed in here" text="Sign-in didn't finish in this browser. Start again from the Vyuham app." action={<BackToLogin />} />;
  }
  if (!link) return <DesktopStep title="Signing you in…" text="One moment." />;
  return (
    <DesktopStep
      title="Return to the Vyuham app"
      text="You're signed in. Your browser may ask to open Vyuham; allow it, then you can close this tab. The link works once and expires in 3 minutes."
      action={
        <a href={link} className="btn-primary flex min-h-11 items-center justify-center rounded-full px-5 text-[15px] font-medium">
          Open Vyuham
        </a>
      }
    />
  );
}
