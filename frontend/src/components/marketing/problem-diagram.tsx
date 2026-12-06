const TOOLS = ["Spreadsheet", "Script", "Pipeline tool", "BI tool"];

/**
 * The problem, as a diagram of two real arrangements: four tools that each keep their own copy and their own
 * access rules, next to one workspace with one copy and one set of rules.
 */
export function ProblemDiagram() {
  return (
    <div className="grid items-start gap-[var(--space-xl)] md:grid-cols-2" aria-label="Diagram: four tools with four copies, against one workspace">
      <figure className="s-figure">
        <ol className="s-tools">
          {TOOLS.map((tool, i) => (
            <li key={tool}>
              <span>{tool}</span>
              <span className="s-tag">Copy {i + 1}</span>
              <span className="s-tag">Own rules</span>
            </li>
          ))}
        </ol>
        <figcaption className="s-caption">Today: four tools, four copies, four sets of rules.</figcaption>
      </figure>

      <figure className="s-figure">
        <div className="s-one">
          <ul>
            {["Pipelines", "SQL Workbench", "Ask", "Dashboards"].map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p>
            <span>One copy</span> of the data, <span>one set</span> of rules.
          </p>
        </div>
        <figcaption className="s-caption">With Vyuham: the same tables for every step.</figcaption>
      </figure>
    </div>
  );
}
