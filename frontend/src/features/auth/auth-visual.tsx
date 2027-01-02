import { cn } from "@/lib/utils";

import { PREVIEW } from "./preview";

const number = new Intl.NumberFormat("en-US");
const [top] = PREVIEW.bars;

/**
 * Right-hand panel of the auth screens: one question from the sample shop, followed down to the orders behind it.
 * The same answer as the live demo on /try. Static markup, no client JS.
 */
export function AuthVisual({ className }: { className?: string }) {
  return (
    <aside aria-labelledby="preview-title" className={cn("relative isolate flex-col items-center justify-center border-line bg-bg-alt px-[clamp(32px,4.5vw,72px)] py-12 lg:border-l", className)}>
      <div className="app-dots" aria-hidden />
      <div className="flex w-full max-w-[600px] flex-col gap-7">
        <h2 id="preview-title" className="font-display text-[clamp(26px,2.4vw,34px)] font-medium leading-[1.15] tracking-[-0.025em] text-balance text-text">
          An answer, and the orders it came from.
        </h2>

        <div className="overflow-hidden rounded-xl border border-line-strong bg-bg shadow-[0_24px_64px_-32px_rgb(0_0_0/0.3)] dark:shadow-[0_24px_64px_-32px_rgb(0_0_0/0.8)]">
          <div className="flex items-center justify-between gap-4 border-b border-line px-6 py-4">
            <p className="text-[15px] text-text">{PREVIEW.question}</p>
            <span className="shrink-0 text-[13px] text-muted">Sample data</span>
          </div>

          <div className="px-6 py-6">
            <p className="font-display text-[21px] font-medium leading-snug tracking-[-0.02em] text-text">{PREVIEW.answer}</p>
            <ul className="mt-5 flex flex-col gap-2.5">
              {PREVIEW.bars.map(({ label, value }, i) => (
                <li key={label} className="grid grid-cols-[64px_minmax(0,1fr)_80px] items-center gap-3 text-[13.5px]">
                  <span className="text-muted">{label}</span>
                  <span className={cn("auth-bar h-5 rounded-[3px]", i === 0 ? "bg-primary" : "bg-faint/45")} style={{ width: `${(value / top.value) * 100}%`, animationDelay: `${200 + i * 70}ms` }} aria-hidden />
                  <span className="text-right tabular-nums text-text">{number.format(value)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="border-t border-line px-6 py-5">
            <h3 className="text-[13px] font-normal text-muted">The SQL it ran</h3>
            <pre className="mt-2.5 overflow-x-auto font-mono text-[13px] leading-[1.65] text-text">{PREVIEW.sql.join("\n")}</pre>
          </div>

          <div className="border-t border-line px-6 pb-5 pt-4">
            <table className="w-full text-left text-[13.5px] tabular-nums">
              <caption className="pb-2 text-left text-[13px] text-muted">
                The first {PREVIEW.rows.length} of {number.format(PREVIEW.orders)} direct orders
              </caption>
              <thead className="sr-only">
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Date</th>
                  <th scope="col">Product</th>
                  <th scope="col">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {PREVIEW.rows.map(({ id, date, product, revenue }) => (
                  <tr key={id} className="border-t border-line">
                    <td className="py-2 pr-3 text-muted">{id}</td>
                    <td className="py-2 pr-3 text-muted">{date}</td>
                    <td className="py-2 pr-3 text-text">{product}</td>
                    <td className="py-2 text-right text-text">{number.format(revenue)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-line-strong font-medium text-text">
                  <th scope="row" colSpan={3} className="pt-2.5 font-medium">
                    All {number.format(PREVIEW.orders)}
                  </th>
                  <td className="pt-2.5 text-right text-highlight">{number.format(top.value)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>
    </aside>
  );
}
