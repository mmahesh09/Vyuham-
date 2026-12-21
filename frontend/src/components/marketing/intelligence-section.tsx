import { AiShowcase } from "@/components/marketing/ai-showcase";
import { Key, SectionHead } from "@/components/marketing/section-head";

/**
 * Homepage: the AI that ships today. Every item is a feature in the app now (Ask, Why, forecasts,
 * unusual-value checks, AI SQL help, the AI Data Engineer), and none of them guesses: each answer is checked
 * against the workspace's own tables, and the AI only sees what the person asking may see.
 *
 * Each feature is shown as the app itself (ai-showcase.tsx), not as a drawing of it.
 */
export function IntelligenceSection() {
  return (
    <section id="intelligence" aria-labelledby="intelligence-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <SectionHead
          id="intelligence-title"
          label="AI in Vyuham"
          body="Every answer is checked against your tables. The AI sees only the datasets and columns the person asking is allowed to see, never the values in masked columns, and every AI request is logged."
        >
          AI that works on <Key>your own data</Key>
        </SectionHead>
        <AiShowcase />
      </div>
    </section>
  );
}
