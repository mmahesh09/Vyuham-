/**
 * The visitor's cookie choice. Nothing optional may load or be stored before it says so: analytics (src/lib/analytics.ts,
 * site-analytics.tsx) and the saved Ask Vyuham chat (enquiry-widget.tsx) all ask here. No choice means no.
 * The choice holds no personal data and stays in this browser; /cookie-policy describes it, so change both together.
 */
export const CONSENT_KEY = "vyuham-consent";
/** Raise when an optional category changes what it covers: everyone is then asked again. */
export const CONSENT_VERSION = 1;
export const CONSENT_DAYS = 180;

export type Choice = { analytics: boolean; functional: boolean };
export type Consent = Choice & { version: number; at: string };

/** The stored choice, or null when there is none, it is damaged, or it is time to ask again. */
export function parseConsent(raw: string | null, now = Date.now()): Consent | null {
  try {
    const c = JSON.parse(raw ?? "null") as Partial<Consent> | null;
    if (c?.version !== CONSENT_VERSION || typeof c.at !== "string") return null;
    const age = now - Date.parse(c.at);
    if (!(age < CONSENT_DAYS * 86_400_000)) return null; // also true for an unreadable date
    return { version: CONSENT_VERSION, at: c.at, analytics: c.analytics === true, functional: c.functional === true };
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
let current: Consent | null = null;
let currentRaw: string | null | undefined; // undefined: not read yet

/** Returns the same object until the stored value changes, as useSyncExternalStore needs. */
export function getConsent(): Consent | null {
  let raw = currentRaw ?? null;
  try {
    raw = localStorage.getItem(CONSENT_KEY) ?? null;
  } catch {
    // Storage blocked: the choice then lasts for this page only.
  }
  if (raw !== currentRaw) {
    currentRaw = raw;
    current = parseConsent(raw);
  }
  return current;
}

export const allows = (category: keyof Choice) => typeof window !== "undefined" && getConsent()?.[category] === true;

export function saveConsent(choice: Choice) {
  const raw = JSON.stringify({ version: CONSENT_VERSION, at: new Date().toISOString(), analytics: choice.analytics, functional: choice.functional });
  try {
    localStorage.setItem(CONSENT_KEY, raw);
    localStorage.removeItem("vyuham-cookie-notice"); // the notice this banner replaced (2027-01)
  } catch {
    currentRaw = raw;
    current = parseConsent(raw);
  }
  listeners.forEach((run) => run());
}

/** Runs on every change, including one made in another tab. */
export function onConsentChange(run: () => void) {
  const fromOtherTab = (e: StorageEvent) => {
    if (e.key === CONSENT_KEY || e.key === null) run();
  };
  listeners.add(run);
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(run);
    window.removeEventListener("storage", fromOtherTab);
  };
}

/** Opens the settings panel from anywhere on the public site (cookie-consent.tsx listens). */
export const OPEN_SETTINGS = "vyuham:cookie-settings";
