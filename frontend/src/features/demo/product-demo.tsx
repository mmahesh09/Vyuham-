"use client";

import { ArrowRight, Check, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { check, compact, DIMENSIONS, EVERYTHING, GROUPS, MEASURES, read, reading, run, showDate, unpack, type Dimension, type Group, type Measure, type Plan, type Shop } from "./engine";

import "./product-demo.css";

const FIRST = "Revenue by month";
const EXAMPLES = [FIRST, "Which channel brings the most revenue?", "Top 3 products in October", "Average order by region", "Refunded orders by product", "Lamp sales last month"];
const ROWS = 8;

const full = new Intl.NumberFormat("en-US");

/**
 * Ask the sample shop anything it can answer. Nothing here is scripted, and nothing here is AI: engine.ts reads the
 * question by rules and works the answer out from the rows. The page says so, and must keep saying so.
 */
export function ProductDemo() {
  const [shop, setShop] = useState<Shop | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState(FIRST);
  const [plan, setPlan] = useState<Plan>({ measure: "revenue", group: "month", filters: {}, ...EVERYTHING, top: 0, lowest: false });
  const [missed, setMissed] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [view, setView] = useState<"rows" | "sql" | "checks">("rows");

  useEffect(() => {
    const stop = new AbortController();
    fetch("/demo/orders.json", { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data) => setShop(unpack(data)))
      .catch(() => !stop.signal.aborted && setFailed(true));
    return () => stop.abort();
  }, [attempt]);

  const answer = useMemo(() => shop && run(shop, plan), [shop, plan]);
  const checks = useMemo(() => (shop && answer ? check(shop, plan, answer) : []), [shop, plan, answer]);

  function change(next: Plan) {
    setPlan(next);
    setPicked(null);
    setMissed("");
  }
  function ask(question: string) {
    setText(question);
    if (!shop || !question.trim()) return;
    const next = read(shop, question);
    if (next) change(next);
    else setMissed(question.trim());
  }

  if (failed)
    return (
      <div className="pd pd--wait" role="alert">
        <p>The sample data didn&apos;t load. Check your connection and try again.</p>
        <button
          type="button"
          className="pd-chip"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Try again
        </button>
      </div>
    );
  if (!shop || !answer)
    return (
      <div className="pd pd--wait" role="status">
        Loading 5,475 sample orders…
      </div>
    );

  const part = answer.parts.find((p) => p.key === picked);
  const rows = part?.orders ?? answer.used;
  const max = Math.max(...answer.parts.map((p) => p.value), 1);
  const share = plan.measure !== "average";
  const passed = checks.filter((c) => c.ok).length;

  return (
    <div className="pd">
      <form
        className="pd-ask"
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <label htmlFor="pd-question">Ask the sample shop</label>
        <div>
          <input id="pd-question" value={text} onChange={(e) => setText(e.target.value)} maxLength={120} autoComplete="off" enterKeyHint="go" />
          <button type="submit" className="d-btn d-btn--ink" disabled={!text.trim()}>
            Ask <ArrowRight aria-hidden />
          </button>
        </div>
      </form>
      <ul className="pd-examples" aria-label="Example questions">
        {EXAMPLES.map((q) => (
          <li key={q}>
            <button type="button" className="pd-chip" onClick={() => ask(q)}>
              {q}
            </button>
          </li>
        ))}
      </ul>

      <p className="pd-label">
        <strong>Sample data, worked out in your browser.</strong> Fixed rules read the question. No AI model or database server is involved.
      </p>

      <div className="pd-sheet">
        <div className="pd-main">
          <div role="status" className="pd-say">
            {missed ? (
              <p className="pd-miss">
                The sample can&apos;t answer “{missed}”. It holds orders with a date, channel, region, product, quantity, revenue and status. Try one of
                the examples above.
              </p>
            ) : (
              <>
                <p className="pd-head">{answer.headline}</p>
                <p className="pd-read">
                  Read as: {reading(plan)}. {full.format(answer.used.length)} of {full.format(shop.orders.length)} orders matched.
                </p>
              </>
            )}
          </div>

          {!missed && (
            <>
              <div className="pd-tune" role="group" aria-label="Change the answer">
                <label>
                  Show
                  <select value={plan.measure} onChange={(e) => change({ ...plan, measure: e.target.value as Measure })}>
                    {Object.entries(MEASURES).map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  by
                  <select value={plan.group} onChange={(e) => change({ ...plan, group: e.target.value as Group, top: 0, lowest: false })}>
                    {Object.entries(GROUPS).map(([key, name]) => (
                      <option key={key} value={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {plan.period !== EVERYTHING.period && (
                  <button type="button" className="pd-chip" onClick={() => change({ ...plan, ...EVERYTHING })} aria-label={`Remove the period ${plan.period}`}>
                    {plan.period} <X aria-hidden />
                  </button>
                )}
                {DIMENSIONS.filter((d) => plan.filters[d]).map((d: Dimension) => (
                  <button
                    key={d}
                    type="button"
                    className="pd-chip"
                    onClick={() => change({ ...plan, filters: { ...plan.filters, [d]: undefined } as Plan["filters"] })}
                    aria-label={`Remove the filter ${plan.filters[d]}`}
                  >
                    {plan.filters[d]} <X aria-hidden />
                  </button>
                ))}
              </div>

              <ul className={plan.group === "month" ? "pd-chart pd-chart--time" : "pd-chart"} aria-label={`${MEASURES[plan.measure]} by ${GROUPS[plan.group].toLowerCase()}`}>
                {answer.parts.map((p) => (
                  <li key={p.key}>
                    <button
                      type="button"
                      aria-pressed={picked === p.key}
                      onClick={() => setPicked(picked === p.key ? null : p.key)}
                      aria-label={`${p.label}: ${compact(p.value)}. Show its ${full.format(p.orders.length)} rows`}
                      style={{ "--v": p.value / max } as React.CSSProperties}
                    >
                      <span className="pd-name">{p.label}</span>
                      <span className="pd-bar" />
                      <span className="pd-val">{compact(p.value)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <section className="pd-proof" aria-label="How this was worked out">
          {missed ? (
            <p className="pd-note">Nothing to show for that question. When the sample can answer one, its rows, SQL and checks appear here.</p>
          ) : (
            <>
              <div className="d-views" role="group" aria-label="Evidence">
                <button type="button" aria-pressed={view === "rows"} onClick={() => setView("rows")}>
                  Rows used
                </button>
                <button type="button" aria-pressed={view === "sql"} onClick={() => setView("sql")}>
                  SQL
                </button>
                <button type="button" aria-pressed={view === "checks"} onClick={() => setView("checks")}>
                  Checks
                </button>
              </div>
              {view === "sql" ? (
                <div className="pd-rows">
                  <pre tabIndex={0} aria-label="The query for this answer">
                    {answer.sql}
                  </pre>
                  <p className="pd-note">
                    The query that matches this answer, written from your question. This page does the same calculation in your browser. In a workspace,
                    Vyuham runs the query on your data.
                  </p>
                </div>
              ) : view === "checks" ? (
                <div className="pd-rows">
                  <p>
                    <strong>
                      {passed} of {checks.length}
                    </strong>{" "}
                    checks passed
                  </p>
                  <ul className="pd-checks">
                    {checks.map((c) => (
                      <li key={c.name}>
                        {c.ok ? <Check aria-hidden /> : <X aria-hidden />}
                        <div>
                          <h3>
                            {c.name}
                            <span className="sr-only">{c.ok ? ": passed" : ": failed"}</span>
                          </h3>
                          <p>{c.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="pd-rows">
                  <p>
                    <strong>{full.format(rows.length)}</strong> {rows.length === 1 ? "order" : "orders"}
                    {part ? ` for ${part.label}` : " used"}
                    {share && rows.length > 0 && `, ${full.format(rows.reduce((n, o) => n + (plan.measure === "revenue" ? o.revenue : plan.measure === "units" ? o.quantity : 1), 0))} in total`}
                  </p>
                  <div className="pd-table">
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">Order</th>
                          <th scope="col">Date</th>
                          <th scope="col">Channel</th>
                          <th scope="col">Product</th>
                          <th scope="col" className="pd-num">
                            Revenue
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.slice(0, ROWS).map((o) => (
                          <tr key={o.id}>
                            <td>{o.id}</td>
                            <td>{showDate(shop, o.day)}</td>
                            <td>{o.channel}</td>
                            <td>{o.product}</td>
                            <td className="pd-num">{full.format(o.revenue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="pd-note">
                    {rows.length > ROWS ? `The first ${ROWS} are shown. ` : ""}
                    {part ? "Press the bar again to see every row." : "Press a bar to see only its rows."}
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
