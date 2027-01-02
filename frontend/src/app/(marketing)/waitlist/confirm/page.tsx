import type { Metadata } from "next";

import { WaitlistFrame, WaitlistLinkAction } from "@/components/marketing/waitlist";

export const metadata: Metadata = { title: "Confirm your email", robots: { index: false, follow: false } };

export default function ConfirmPage() {
  return (
    <WaitlistFrame short>
      <h1>Confirm your place on the waitlist</h1>
      <p className="wl__lead">This tells us the address is yours, so we can write to you when early access opens.</p>
      <WaitlistLinkAction action="confirm" label="Confirm my email" working="Confirming…" done="Your email is confirmed. We'll notify you when Vyuham early access becomes available." />
    </WaitlistFrame>
  );
}
