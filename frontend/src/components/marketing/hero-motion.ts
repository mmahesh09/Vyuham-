import { useSyncExternalStore } from "react";

/**
 * Whether the hero's background (the clouds, the rings and the logo row) is paused. It is shared because a desktop has a
 * button for it (hero-sky.tsx), while on a phone the film's own button pauses both (hero-film.tsx).
 */
let paused = false;
const listeners = new Set<() => void>();

export function setBackgroundPaused(next: boolean) {
  if (next === paused) return;
  paused = next;
  listeners.forEach((tell) => tell());
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

export const useBackgroundPaused = () => useSyncExternalStore(subscribe, () => paused, () => false);

/** One button for both: where light-home.css hides the background's button. With reduced motion the background stands still. */
const ONE_BUTTON = "(max-width: 48rem) and (prefers-reduced-motion: no-preference)";

function subscribeWidth(tell: () => void) {
  const query = matchMedia(ONE_BUTTON);
  query.addEventListener("change", tell);
  return () => query.removeEventListener("change", tell);
}

export const useOneButton = () => useSyncExternalStore(subscribeWidth, () => matchMedia(ONE_BUTTON).matches, () => false);
