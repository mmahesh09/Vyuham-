"use client";

import { useSyncExternalStore } from "react";

/**
 * True while the media query matches. `serverValue` is used on the server and during hydration, so the
 * first client render matches the HTML; the real value follows right after.
 */
export function useMediaQuery(query: string, serverValue = false): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
