import { Shot } from "@/components/marketing/product-story";
import { RoleLens } from "@/components/marketing/role-lens";
import { Key, SectionHead } from "@/components/marketing/section-head";

/**
 * Homepage: the whole product in three pictures. Each step is a short title, one line and the real screen,
 * so a visitor understands Vyuham by looking, not by reading.
 */
export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <SectionHead id="how-title" label="How it works">
          Build it. Ask it. <Key>Govern it.</Key>
        </SectionHead>

        <div className="s-split" data-animate>
          <div className="s-split__text s-stack-md">
            <p className="s-step-n">01 · Data Engineering</p>
            <h3 className="s-h3">Clean your data on a canvas</h3>
            <p className="s-body">Pipelines turn raw tables into trusted ones and stop bad rows at a quality gate. A pipeline can merge new rows into Gold by key, or start when another one finishes.</p>
          </div>
          <Shot
            className="s-split__media"
            src="/product/pipeline.webp"
            width={2400}
            height={1454}
            alt="A pipeline on the Vyuham canvas: read orders, remove duplicates, keep paid orders, a quality gate, daily revenue, then write a Gold table."
            sizes="(min-width: 1440px) 760px, 100vw"
          />
        </div>

        <div className="s-split s-split--rev s-mt-3xl" data-animate>
          <div className="s-split__text s-stack-md">
            <p className="s-step-n">02 · Analytics & BI</p>
            <h3 className="s-h3">Ask in plain English</h3>
            <p className="s-body">Claude reads the question. Vyuham checks every column, filter and date against your tables, then draws the chart with a one-line answer. On dashboards, a line chart can show a forecast and flag unusual points, and Why shows which segments drove a change.</p>
          </div>
          <Shot
            className="s-split__media"
            src="/product/ask.webp"
            width={2400}
            height={1239}
            alt="Ask in Vyuham: the question “revenue by channel” answered with “Direct leads with 41% of total revenue” and a bar chart by channel."
            sizes="(min-width: 1440px) 864px, 100vw"
          />
        </div>

        <div className="s-split s-mt-3xl" data-animate>
          <div className="s-split__text s-stack-md">
            <p className="s-step-n">03 · Governance & Security</p>
            <h3 className="s-h3">Each role sees only what it should</h3>
            <p className="s-body">Mask a column once. It stays masked in every query, dashboard, export and link, and the AI never sees its values.</p>
          </div>
          <div className="s-split__media">
            <RoleLens />
          </div>
        </div>
      </div>
    </section>
  );
}
