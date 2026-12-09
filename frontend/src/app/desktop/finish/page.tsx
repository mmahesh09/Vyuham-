"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";

import { authClient } from "@/lib/auth-client";

import { BackToLogin, DesktopStep } from "../desktop-step";

/** Inside the desktop app: redeems the token from /desktop/handoff, which sets this window's session cookie. */
function Finish() {
  const token = useSearchParams().get("token");
  const [failed, setFailed] = useState(false);
  const started = useRef(false); // The token works once; a second verify (React's double effect in dev) would fail.

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!token) return setFailed(true);
    authClient.oneTimeToken.verify({ token }).then(
      ({ error }) => (error ? setFailed(true) : window.location.replace("/home")),
      () => setFailed(true),
    );
  }, [token]);

  if (failed) {
    return <DesktopStep title="That sign-in link has expired" text="Links from the browser work once and only for 3 minutes. Log in again to get a new one." action={<BackToLogin />} />;
  }
  return <DesktopStep title="Signing you in…" text="Opening your workspace." />;
}

export default function DesktopFinish() {
  return (
    <Suspense fallback={<DesktopStep title="Signing you in…" text="Opening your workspace." />}>
      <Finish />
    </Suspense>
  );
}
