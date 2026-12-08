/* Homepage section 3. The problem as the README states it: four tools, each with its own copy and its own rules. */
const TODAY = [
  { tool: "A spreadsheet", text: "Exported by hand, out of date by the next morning.", tag: "copy 1" },
  { tool: "A few scripts", text: "Clean the data on one person's machine.", tag: "copy 2" },
  { tool: "A pipeline tool", text: "Loads the tables again, with its own logins.", tag: "copy 3" },
  { tool: "A BI tool", text: "Reads yet another copy, under another set of permissions.", tag: "copy 4" },
];

const WITH = [
  { tool: "Connect once", text: "Upload the file, or add a read-only database connection.", tag: "Kaveri" },
  { tool: "Clean it in pipelines and SQL", text: "Quality checks stop bad rows before Gold.", tag: "Kaveri" },
  { tool: "Ask and share", text: "Questions and dashboards read the Gold tables the pipeline wrote.", tag: "Vyuham" },
  { tool: "One set of access rules", text: "Masking by role holds in every query, export and share link.", tag: "Both" },
];

export function ProblemSolution() {
  return (
    <section id="problem" aria-labelledby="problem-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <div className="s-head" data-animate>
          <h2 id="problem-title" className="s-h2">
            Four tools. Four copies of the same numbers.
          </h2>
          <p className="s-lead">
            Most small data teams run a spreadsheet, a few scripts, a pipeline tool and a BI tool. Each keeps its own
            copy of the data and its own access rules, so the same number comes out different in each place and nobody
            is sure who can see what.
          </p>
        </div>

        <div className="s-ps" data-animate>
          <div className="s-ps__col">
            <div className="s-ps__head">
              <h3 className="s-ps__title">Today</h3>
              <span className="s-ps__count">4 copies, 4 sets of rules</span>
            </div>
            {TODAY.map((r) => (
              <div key={r.tool} className="s-ps__row">
                <p className="m-0">
                  <b>{r.tool}</b>
                  <span>{r.text}</span>
                </p>
                <span className="s-ps__tag">{r.tag}</span>
              </div>
            ))}
          </div>
          <div className="s-ps__col s-ps__col--after">
            <div className="s-ps__head">
              <h3 className="s-ps__title">With Vyuham</h3>
              <span className="s-ps__count">1 copy, 1 set of rules</span>
            </div>
            {WITH.map((r) => (
              <div key={r.tool} className="s-ps__row">
                <p className="m-0">
                  <b>{r.tool}</b>
                  <span>{r.text}</span>
                </p>
                <span className="s-ps__tag">{r.tag}</span>
              </div>
            ))}
          </div>
        </div>

        <div id="one-copy" className="s-mt-3xl s-anchor">
          <div className="s-stack-lg s-measure" data-animate>
            <h3 className="s-h2">Kaveri writes it. Vyuham reads it.</h3>
            <p className="s-body">
              When a pipeline writes a Gold table, the next question asked in Vyuham reads those same rows, under the same
              access rules. Nothing is exported between the two teams.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
