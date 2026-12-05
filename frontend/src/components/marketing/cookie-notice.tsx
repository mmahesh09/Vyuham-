"use client";

import { useEffect, useState } from "react";

import { NotificationStack, type Notice } from "@/components/ui/notification-stack";
import { COOKIE_NOTICE_KEY } from "@/lib/site";

const NOTICES: Notice[] = [
  {
    id: "cookie-notice",
    badge: "Cookies",
    title: "One essential cookie",
    text: "We set a single cookie to keep you signed in. No tracking or advertising cookies, and our analytics use none.",
    action: { label: "Cookie policy", href: "/cookies" },
    pattern: "orbit",
  },
];

/**
 * The cookie notice, bottom right (full width on phones). Only the essential sign-in cookie is set, so there
 * is nothing to accept or reject: the notice informs, and stays dismissed once closed.
 * Renders nothing on the server and until the stored choice is read, so the HTML never shows a notice that
 * the visitor already closed.
 */
export function CookieNotice() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      setShow(localStorage.getItem(COOKIE_NOTICE_KEY) !== "1");
    } catch {
      // Storage blocked (private mode, strict settings): show it; dismissing then lasts for this page only.
      setShow(true);
    }
  }, []);

  if (!show) return null;

  return (
    <div className="cookie-notice">
      <NotificationStack
        notices={NOTICES}
        onDismiss={() => {
          try {
            localStorage.setItem(COOKIE_NOTICE_KEY, "1");
          } catch {}
        }}
      />
    </div>
  );
}
