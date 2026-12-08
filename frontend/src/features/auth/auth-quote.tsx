"use client";

import { usePathname } from "next/navigation";

import { Typewriter } from "@/components/ui/typewriter";

/** The auth panel's headline: one line for signing up, one for everything else, typed out. */
export function AuthQuote() {
  const signingUp = usePathname().startsWith("/signup");
  return (
    <Typewriter
      text={
        signingUp
          ? "Connect a source and get your first clean table in minutes."
          : "Every run shows its steps, its log and the rows it wrote."
      }
    />
  );
}
