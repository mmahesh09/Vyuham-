"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { getConsent, onConsentChange, OPEN_SETTINGS, saveConsent, type Choice } from "@/lib/consent";

import "./cookie-consent.css";

const ALL: Choice = { analytics: true, functional: true };
const NONE: Choice = { analytics: false, functional: false };

const OPTIONAL: { id: keyof Choice; name: string; text: string }[] = [
  {
    id: "analytics",
    name: "Analytics",
    text: "Shows us which pages and buttons are used, and reports errors. Uses PostHog, Umami and Vercel Web Analytics. None of it is loaded while this is off.",
  },
  {
    id: "functional",
    name: "Functional",
    text: "Keeps your Ask Vyuham chat while you move between pages, until you close the tab. While this is off, the chat works but starts again on each visit.",
  },
];

/**
 * The cookie banner and its settings panel, on public pages. Nothing is drawn on the server or before the stored choice
 * is read, so someone who already decided never sees it flash. Accept and Reject are the same button on purpose: making
 * one louder would steer the answer. Closing the panel without saving changes nothing.
 */
export function CookieConsent() {
  const consent = useSyncExternalStore(onConsentChange, getConsent, () => undefined);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Choice>(NONE);
  const banner = useRef<HTMLElement>(null);
  const asking = consent === null;

  useEffect(() => {
    const show = () => {
      setDraft({ ...NONE, ...getConsent() });
      setOpen(true);
    };
    window.addEventListener(OPEN_SETTINGS, show);
    return () => window.removeEventListener(OPEN_SETTINGS, show);
  }, []);

  // The page keeps this much free at its end, and the chat button moves up by it, so the banner never hides either.
  useEffect(() => {
    const el = banner.current;
    if (!asking || !el) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--consent-h", `${el.offsetHeight + 16}px`));
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--consent-h");
    };
  }, [asking]);

  const decide = (choice: Choice) => {
    saveConsent(choice);
    setOpen(false);
  };

  return (
    <>
      {asking && (
        <section ref={banner} aria-labelledby="consent-title" className="consent">
          <div className="consent__text">
            <h2 id="consent-title">Your Privacy Matters</h2>
            <p>
              We use cookies and similar technologies to improve your experience, understand website usage and support essential website
              functionality. <Link href="/cookie-policy">Cookie Policy</Link>
            </p>
          </div>
          <div className="consent__act">
            <button type="button" className="consent__btn" onClick={() => decide(ALL)}>
              Accept All
            </button>
            <button type="button" className="consent__btn" onClick={() => decide(NONE)}>
              Reject Optional
            </button>
            <button type="button" className="consent__btn consent__btn--quiet" onClick={() => window.dispatchEvent(new Event(OPEN_SETTINGS))}>
              Cookie Settings
            </button>
          </div>
        </section>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="consent-panel max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-6 sm:max-w-xl">
          <DialogTitle className="consent-panel__title">Cookie Settings</DialogTitle>
          <DialogDescription className="consent-panel__lead">
            Choose what this site may use. You can change this at any time from the link at the bottom of every page.
          </DialogDescription>
          <ul>
            <li>
              <div>
                <h3>Strictly Necessary</h3>
                <p>Keeps you signed in, remembers this choice and the light or dark look you picked. The site can&apos;t work properly without it.</p>
              </div>
              <span className="consent-panel__state">Always on</span>
            </li>
            {OPTIONAL.map(({ id, name, text }) => (
              <li key={id}>
                <div>
                  <h3 id={`consent-${id}`}>{name}</h3>
                  <p id={`consent-${id}-text`}>{text}</p>
                </div>
                <Switch
                  checked={draft[id]}
                  onCheckedChange={(on) => setDraft((d) => ({ ...d, [id]: on }))}
                  aria-labelledby={`consent-${id}`}
                  aria-describedby={`consent-${id}-text`}
                />
              </li>
            ))}
            <li>
              <div>
                <h3>Marketing</h3>
                <p>We don&apos;t use advertising or marketing cookies. If that ever changes, we will ask you first.</p>
              </div>
              <span className="consent-panel__state">Not used</span>
            </li>
          </ul>
          <div className="consent__act consent-panel__act">
            <button type="button" className="consent__btn consent__btn--save" onClick={() => decide(draft)}>
              Save Preferences
            </button>
            <button type="button" className="consent__btn" onClick={() => decide(ALL)}>
              Accept All
            </button>
            <button type="button" className="consent__btn" onClick={() => decide(NONE)}>
              Reject Optional
            </button>
          </div>
          <p className="consent-panel__links">
            <Link href="/privacy" onClick={() => setOpen(false)}>
              Privacy Policy
            </Link>
            <Link href="/cookie-policy" onClick={() => setOpen(false)}>
              Cookie Policy
            </Link>
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Opens the panel: in the footer and on the cookie policy page. */
export function CookieSettingsButton({ className, children = "Cookie settings" }: { className?: string; children?: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(OPEN_SETTINGS))}>
      {children}
    </button>
  );
}
