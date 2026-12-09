"use client";

import { useEffect, useRef, useState } from "react";

/* Sample customers. Masked values follow the product's partial masking: first letter and domain, last digits. */
const ROWS = [
  { name: "Asha Rao", email: ["asha.rao@gmail.com", "a•••@gmail.com"], phone: ["+91 98450 12210", "+91 ••••• ••210"] },
  { name: "Vikram N", email: ["vikram.n@acme.in", "v•••@acme.in"], phone: ["+91 99012 34884", "+91 ••••• ••884"] },
  { name: "Meera K", email: ["meera.k@outlook.com", "m•••@outlook.com"], phone: ["+91 97311 08031", "+91 ••••• ••031"] },
] as const;

const LENSES = [
  { id: "owner", label: "Owner", note: "Owners always see full values." },
  { id: "analyst", label: "Analyst or share link", note: "Partial masking: enough to recognise a row, never the full value." },
  { id: "ai", label: "AI request", note: "The AI is sent table and column names only, never the values." },
] as const;

type Lens = (typeof LENSES)[number]["id"];

const NOISE = "abcdefghijklmnopqrstuvwxyz0123456789@#•";

function cell(lens: Lens, pair: readonly [string, string]) {
  if (lens === "ai") return "not sent";
  return lens === "owner" ? pair[0] : pair[1];
}

/** Text that resolves from noise to its value, left to right, whenever the value changes. */
function Scramble({ text, play }: { text: string; play: boolean }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (!play || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShown(text);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 520);
      const fixed = Math.floor(p * text.length);
      setShown(
        text
          .split("")
          .map((c, i) => (i < fixed || c === " " ? c : NOISE[(Math.random() * NOISE.length) | 0]))
          .join(""),
      );
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, play]);
  return <>{shown}</>;
}

/**
 * One customer table, read through each role. Switching the lens re-resolves the cells, so the point of the
 * section (one rule, read differently by each role) is something you do rather than something you read.
 */
export function RoleLens() {
  const [lens, setLens] = useState<Lens>("analyst");
  const [seen, setSeen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return;
        setSeen(true);
        io.disconnect();
      },
      { rootMargin: "0px 0px -15% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const current = LENSES.find((l) => l.id === lens)!;

  return (
    <div ref={ref} className="s-lens">
      <div className="s-lens__bar" role="group" aria-label="View the table as">
        <span className="s-lens__label">View as</span>
        {LENSES.map((l) => (
          <button
            key={l.id}
            type="button"
            className="s-lens__opt"
            aria-pressed={lens === l.id}
            onClick={() => setLens(l.id)}
          >
            {l.label}
          </button>
        ))}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="s-lens__table">
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">
                Email <span className="s-lens__flag">Confidential</span>
              </th>
              <th scope="col">
                Phone <span className="s-lens__flag">Confidential</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.name}>
                <td>{lens === "ai" ? "not sent" : r.name}</td>
                <td className="s-num" data-lens={lens}>
                  <Scramble text={cell(lens, r.email)} play={seen} />
                </td>
                <td className="s-num" data-lens={lens}>
                  <Scramble text={cell(lens, r.phone)} play={seen} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="s-lens__note" aria-live="polite">
        {current.note}
      </p>
    </div>
  );
}
