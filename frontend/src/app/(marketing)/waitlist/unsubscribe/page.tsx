import type { Metadata } from "next";

import { WaitlistFrame, WaitlistLinkAction } from "@/components/marketing/waitlist";

export const metadata: Metadata = { title: "Leave the waitlist", robots: { index: false, follow: false } };

/** Works even while the waitlist itself is closed: whoever got an email from us can always leave. */
export default function UnsubscribePage() {
  return (
    <WaitlistFrame short>
      <h1>Leave the waitlist?</h1>
      <p className="wl__lead">You won&apos;t get any more waitlist emails, and we delete your waitlist details after 30 days.</p>
      <WaitlistLinkAction action="unsubscribe" label="Unsubscribe" working="Unsubscribing…" done="You're unsubscribed. We won't send you any more waitlist emails." />
    </WaitlistFrame>
  );
}
