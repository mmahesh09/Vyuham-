"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/*
 * One small batch of sample orders, followed all the way: 8 raw rows, 5 after cleaning, 3 daily totals, 1 answer.
 * The numbers add up on purpose (1,240 + 3,630 + 2,620 = 7,490, and 3,630 is 48% of it): change one, change all.
 */
const BRONZE: [id: string, day: string, channel: string, amount: string, status: string, issue?: string][] = [
  ["1041", "3 Nov", "Direct", "1,240", "paid"],
  ["1041", "3 Nov", "Direct", "1,240", "paid", "Duplicate"],
  ["1042", "3 Nov", "Email", "", "paid", "No amount"],
  ["1043", "4 Nov", "Ads", "860", "refunded", "Not paid"],
  ["1044", "4 Nov", "Direct", "2,150", "paid"],
  ["1045", "4 Nov", "Email", "1,480", "paid"],
  ["1046", "5 Nov", "Direct", "1,900", "paid"],
  ["1047", "5 Nov", "Ads", "720", "paid"],
];
const SILVER = BRONZE.filter((r) => !r[5]);
const GOLD = [
  { day: "3 Nov", orders: 1, revenue: "1,240", share: 34 },
  { day: "4 Nov", orders: 2, revenue: "3,630", share: 100 },
  { day: "5 Nov", orders: 2, revenue: "2,620", share: 72 },
];

const STEPS = [
  { count: "8", unit: "raw rows", title: "It arrives messy.", text: "Bronze keeps the orders exactly as your database has them, with the duplicate, the blank and the refund." },
  { count: "5", unit: "clean rows", title: "It gets cleaned.", text: "Silver drops the duplicate, stops the blank at a quality gate and keeps only paid orders." },
  { count: "3", unit: "daily totals", title: "It adds up.", text: "Gold holds one trusted row a day, ready for every dashboard and every question." },
  { count: "1", unit: "answer", title: "You just ask.", text: "The answer comes from Gold, and it says which rows it used." },
];

/**
 * The page's centrepiece: scrolling builds Bronze, Silver and Gold on top of each other, each a real table lying in
 * space, then the camera turns to face the answer. The pinning is CSS (apple-story.css); this only reports how far
 * the reader is (`data-step`). With reduced motion, or no JavaScript, the four steps are a plain list.
 */
export function Story() {
  const ref = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const p = -box.top / Math.max(1, box.height - window.innerHeight);
      setStep(Math.max(0, Math.min(STEPS.length - 1, Math.floor(p * STEPS.length))));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  const plane = (i: number) => cn("a-plane", i === step && "is-now", i < step && "is-under");

  return (
    <section ref={ref} id="story" aria-labelledby="story-title" className="a-story" data-step={step}>
      <div className="a-story__pin">
        <div className="a-story__copy">
          <h2 id="story-title" className="a-story__title">
            From raw to ready
          </h2>
          <ol className="a-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className={cn("a-step", i === step && "is-now", i < step && "is-past")}>
                <p className="a-step__count">
                  <b>{s.count}</b> {s.unit}
                </p>
                <h3 className="a-h3">{s.title}</h3>
                <p className="a-step__text">{s.text}</p>
              </li>
            ))}
          </ol>
          <div className="a-story__bar" aria-hidden>
            {STEPS.map((s, i) => (
              <span key={s.title} className={cn(i <= step && "is-on")} />
            ))}
          </div>
          <p className="a-story__note">Sample orders</p>
        </div>

        <div className="a-scene" aria-hidden>
          <div className="a-stack">
            <div className={cn(plane(0), "a-plane--bronze")} style={{ "--n": 0 } as React.CSSProperties}>
              <p className="a-plane__name">Bronze <span>raw_orders</span></p>
              <table>
                <tbody>
                  {BRONZE.map((r, i) => (
                    <tr key={i} className={cn(r[5] && "is-bad")}>
                      {r.slice(0, 5).map((c, j) => (
                        <td key={j}>{c || "—"}</td>
                      ))}
                      <td>{r[5] && <em>{r[5]}</em>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={cn(plane(1), "a-plane--silver")} style={{ "--n": 1 } as React.CSSProperties}>
              <p className="a-plane__name">Silver <span>orders_clean</span></p>
              <table>
                <tbody>
                  {SILVER.map((r) => (
                    <tr key={r[0]}>
                      {r.slice(0, 5).map((c, j) => (
                        <td key={j}>{c}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={cn(plane(2), "a-plane--gold")} style={{ "--n": 2 } as React.CSSProperties}>
              <p className="a-plane__name">Gold <span>daily_revenue</span></p>
              <table>
                <tbody>
                  {GOLD.map((g) => (
                    <tr key={g.day}>
                      <td>{g.day}</td>
                      <td>{g.orders === 1 ? "1 order" : `${g.orders} orders`}</td>
                      <td>{g.revenue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={cn(plane(3), "a-plane--ask")} style={{ "--n": 3 } as React.CSSProperties}>
              <p className="a-ask__q">Which day sold the most?</p>
              <p className="a-ask__a">4 Nov leads with 48% of total revenue</p>
              <div className="a-ask__bars">
                {GOLD.map((g) => (
                  <div key={g.day} style={{ "--h": `${g.share}%` } as React.CSSProperties}>
                    <b>{g.revenue}</b>
                    <i />
                    <span>{g.day}</span>
                  </div>
                ))}
              </div>
              <p className="a-ask__src">Used 3 rows, all of daily_revenue</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* Sample customers. Masked values follow the product's partial masking: first letter and domain, last digits. */
const PEOPLE = [
  { name: "Asha Rao", email: ["asha.rao@gmail.com", "a•••@gmail.com"], phone: ["+91 98450 12210", "+91 ••••• ••210"] },
  { name: "Vikram N", email: ["vikram.n@acme.in", "v•••@acme.in"], phone: ["+91 99012 34884", "+91 ••••• ••884"] },
  { name: "Meera K", email: ["meera.k@outlook.com", "m•••@outlook.com"], phone: ["+91 97311 08031", "+91 ••••• ••031"] },
];
const ROLES = ["Owner", "Analyst"];

/** The same customers seen by two roles. Starts masked, because that is the point of the section. */
export function RoleTable() {
  const [role, setRole] = useState(1);
  return (
    <div className="a-role">
      <div className="a-role__switch" role="group" aria-label="View the table as">
        {ROLES.map((r, i) => (
          <button key={r} type="button" aria-pressed={role === i} onClick={() => setRole(i)}>
            {r}
          </button>
        ))}
      </div>
      <table className="a-mask">
        <caption className="sr-only">Sample customers as the chosen role sees them</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Customer</th>
            <th scope="col">Email</th>
            <th scope="col">Phone</th>
          </tr>
        </thead>
        <tbody>
          {PEOPLE.map((p) => (
            <tr key={p.name}>
              <th scope="row">{p.name}</th>
              <td>
                <span key={role}>{p.email[role]}</span>
              </td>
              <td>
                <span key={role}>{p.phone[role]}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="a-role__note" aria-live="polite">
        {role === 0 ? "Owners always see full values." : "Enough to recognise a row, never the full value."}
      </p>
    </div>
  );
}
