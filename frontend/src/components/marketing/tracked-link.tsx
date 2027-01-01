"use client";

import { track } from "@vercel/analytics";
import Link from "next/link";
import posthog from "@/lib/analytics";
import { allows } from "@/lib/consent";

/**
 * A site link that records which call to action was used, if the visitor accepted analytics.
 * `place` says where on the site it sits, e.g. "hero" or "pricing:pro".
 */
export function TrackedLink({ place, onClick, ...props }: React.ComponentProps<typeof Link> & { place: string }) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        if (allows("analytics")) track("cta_click", { place, href: String(props.href) });
        if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture("marketing_cta_clicked", { placement: place });
        onClick?.(e);
      }}
    />
  );
}
