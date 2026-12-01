"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

/** Share a post: copy its link, or open LinkedIn's share dialog with it. */
export function ShareLinks({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked (insecure context or denied): the link is still in the address bar.
    }
  };

  const btn = "inline-flex h-9 items-center gap-2 rounded-md border border-line-strong px-3 text-[13px] font-medium text-muted transition-colors hover:border-text hover:text-text";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-2 font-mono text-[11px] uppercase tracking-[0.08em] text-faint">Share</span>
      <button type="button" onClick={copy} className={btn} aria-live="polite">
        {copied ? <Check className="size-3.5 text-highlight" aria-hidden /> : <Link2 className="size-3.5" aria-hidden />}
        {copied ? "Link copied" : "Copy link"}
      </button>
      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`}
        target="_blank"
        rel="noopener noreferrer"
        className={btn}
      >
        LinkedIn
      </a>
    </div>
  );
}
