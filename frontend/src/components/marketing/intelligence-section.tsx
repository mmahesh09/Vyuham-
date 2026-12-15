/**
 * Homepage: the AI that ships today, one line each. Every item is a feature in the app now (Ask, Why,
 * forecasts, unusual-value checks, the AI Data Engineer, AI SQL help), and none of them guesses: each answer is
 * checked against the workspace's own tables, and the AI only sees what the person asking may see.
 */
const CAPABILITIES: { title: string; text: string }[] = [
  {
    title: "Ask in plain English",
    text: "Type a question and get a chart with a one-line answer. Vyuham checks every column, filter and date against your tables before it runs the query.",
  },
  {
    title: "Find out why it changed",
    text: "When a number moves, the Why panel shows which segments drove the change, so you don't have to slice it by hand.",
  },
  {
    title: "See where it is heading",
    text: "Line charts on a dashboard can show a forecast next to the actuals, and flag points that are out of the ordinary.",
  },
  {
    title: "Catch unusual changes",
    text: "Your quality checks run each time a dataset refreshes. Add the Unusual change rule and Vyuham warns you when a value jumps or drops outside its normal range.",
  },
  {
    title: "Describe a pipeline, get a draft",
    text: "Tell the AI Data Engineer what table you need. It drafts the pipeline on the canvas and test-runs it. Nothing is saved until you approve it.",
  },
  {
    title: "Write and fix SQL with AI",
    text: "In the SQL Workbench, AI writes a query from a question, explains one, fixes an error or suggests a faster version.",
  },
];

export function IntelligenceSection() {
  return (
    <section id="intelligence" aria-labelledby="intelligence-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <div className="s-head" data-animate>
          <h2 id="intelligence-title" className="s-h2">
            AI that works on your own data
          </h2>
          <p className="s-body">
            Every answer is checked against your tables. The AI sees only the datasets and columns the person asking is allowed to see, never the values in masked columns, and every AI request is logged.
          </p>
        </div>
        <dl className="s-facts" data-animate>
          {CAPABILITIES.map(({ title, text }) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
