"use client";

import { track } from "@vercel/analytics";
import Link from "next/link";

/**
 * A site link that records which call to action was used (Vercel Analytics: no cookies, no personal data).
 * `place` says where on the site it sits, e.g. "hero" or "pricing:pro".
 */
export function TrackedLink({ place, onClick, ...props }: React.ComponentProps<typeof Link> & { place: string }) {
  return (
    <Link
      {...props}
      onClick={(e) => {
        track("cta_click", { place, href: String(props.href) });
        onClick?.(e);
      }}
    />
  );
}
