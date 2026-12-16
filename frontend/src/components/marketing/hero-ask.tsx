"use client";

import { CornerDownLeft, MessageSquareText } from "lucide-react";
import { useEffect, useState } from "react";

import { TrackedLink } from "@/components/marketing/tracked-link";

/** The questions the /try page answers on its sample data. */
const QUESTIONS = ["Revenue by month", "Revenue over the last 30 days", "Orders per day"];

/**
 * A prompt bar that types the sample questions one after another and opens /try, where they are answered.
 * It is a link styled as an input: the sample page has the real asking. Under reduced motion it shows the
 * first question, still.
 */
export function HeroAsk() {
  const [text, setText] = useState(QUESTIONS[0]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Hold the full question, erase it, move to the next, type it, hold again.
    let q = 0;
    let n = QUESTIONS[0].length;
    let typing = false;
    let timer = window.setTimeout(function step() {
      if (typing) n += 1;
      else n -= 1;
      if (n < 0) {
        q = (q + 1) % QUESTIONS.length;
        n = 0;
        typing = true;
      }
      setText(QUESTIONS[q].slice(0, n));
      let wait = typing ? 55 : 22;
      if (typing && n === QUESTIONS[q].length) {
        typing = false;
        wait = 2400;
      }
      timer = window.setTimeout(step, wait);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <TrackedLink place="hero:ask" href="/try" className="s-ask" aria-label="Ask the sample data a question">
      <MessageSquareText className="s-ask__icon" size={16} aria-hidden />
      <span className="s-ask__text" aria-hidden>
        {text}
        <span className="s-ask__caret" />
      </span>
      <kbd className="s-ask__key" aria-hidden>
        <CornerDownLeft size={13} />
      </kbd>
    </TrackedLink>
  );
}
