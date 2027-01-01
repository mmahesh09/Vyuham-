import { Plus } from "lucide-react";

export type Faq = { q: string; a: string }[];

/** Questions and answers, readable on the page. Pass the same list to `faqPage` (json-ld.tsx), so search engines see what people see. */
export function FaqSection({ faq, title = "Questions" }: { faq: Faq; title?: string }) {
  return (
    <section id="questions" aria-labelledby="faq-title" className="s-section s-rule s-anchor">
      <div className="s-container s-grid">
        <h2 id="faq-title" className="s-h2 col-span-12 lg:col-span-4">
          {title}
        </h2>
        <div className="s-faq col-span-12 lg:col-span-8">
          {faq.map(({ q, a }) => (
            <details key={q}>
              <summary>
                {q}
                <Plus aria-hidden />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
