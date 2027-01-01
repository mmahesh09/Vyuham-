"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";

/** A code example with a button that copies it. A blocked clipboard says so, and the code can still be selected. */
export function CodeBlock(props: ComponentPropsWithoutRef<"pre">) {
  const code = useRef<HTMLPreElement>(null);
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 1800);
    return () => window.clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.current?.textContent?.trimEnd() ?? "");
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  return (
    <div className="relative my-1 min-w-0">
      <pre {...props} ref={code} />
      <button
        type="button"
        onClick={copy}
        aria-label="Copy code"
        title="Copy code"
        className="absolute top-2 right-2 grid size-10 place-items-center rounded-lg border border-line bg-surface text-muted transition-colors hover:bg-surface-2 hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight"
      >
        {state === "copied" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      </button>
      <span role="status" className="sr-only">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy. Select the code instead." : ""}
      </span>
    </div>
  );
}
