import "./answer-working.css";

/** The sample workspace's own answer (public/product/check-worked.webp): change one, change the other. */
const CHANNELS = [
  { name: "Direct", revenue: "3.2M", share: 41 },
  { name: "Email", revenue: "1.8M", share: 24 },
  { name: "Ads", revenue: "1.7M", share: 21 },
  { name: "Referral", revenue: "1.1M", share: 14 },
];

/** Worded as the app words them (backend/app/work.py). */
const STEPS = ["Read the data in orders", "Added up revenue", "Grouped by channel"];

/** One question, its answer, and how it was worked out. */
export function AnswerWorking() {
  return (
    <figure className="d-answer">
      <figcaption>
        <span>revenue by channel</span>
        <small>Sample workspace</small>
      </figcaption>
      <div>
        <p className="d-answer__line">Direct leads with 41% of total revenue</p>
        <table>
          <caption className="sr-only">Revenue by channel</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Channel</th>
              <th scope="col">Revenue</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {CHANNELS.map((c) => (
              <tr key={c.name}>
                <th scope="row">
                  {c.name}
                  <i style={{ width: `${(c.share / CHANNELS[0].share) * 100}%` }} aria-hidden />
                </th>
                <td>{c.revenue}</td>
                <td>{c.share}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <p className="d-answer__label">How this was worked out</p>
        <ol>
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p>Used 5,475 rows, all of orders. The 4 values add up to 78,40,141, the same as the total revenue.</p>
      </div>
    </figure>
  );
}
