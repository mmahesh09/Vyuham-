import { FactRows, Shot, type ChapterPoint } from "@/components/marketing/product-story";
import { RevealWords } from "@/components/marketing/reveal-words";
import { RoleLens } from "@/components/marketing/role-lens";

/** Every place a masking rule is applied. From the FAQ and the share-link feature; nothing here is new. */
const SURFACES: { title: string; text: string; state?: string }[] = [
  { title: "Queries and previews", text: "SQL Workbench results and table previews return the masked value." },
  { title: "Exports", text: "CSV and Excel files carry only what the role is allowed to see." },
  { title: "Dashboards", text: "Every chart and table reads through the same rule." },
  { title: "Share links", text: "People outside the workspace see the masked value, and you can turn a link off." },
  { title: "AI requests", text: "The AI sees table and column names, never the values.", state: "Names only" },
];

const SHARED: ChapterPoint[] = [
  { title: "A scanner for sensitive data", text: "Flags emails, phone numbers, names, addresses, financial details and government IDs." },
  { title: "Roles per workspace", text: "Owner, admin, analyst and viewer. Owners always see full values." },
  { title: "An audit log", text: "Exports and changes to policies and access are recorded." },
];

/**
 * Homepage governance: one rule followed from where it is set to everywhere it holds. The owner's screen, full
 * width; then the same rows read through each role, next to the list of places the rule applies.
 */
export function GovernanceSection() {
  return (
    <section id="governance" aria-labelledby="governance-title" className="s-section s-rule s-anchor">
      <div className="s-container">
        <div className="s-head" data-animate>
          <RevealWords id="governance-title" className="s-h2" text="Mask a column once. It stays masked everywhere." />
          <p className="s-lead">
            <b>
              <span className="s-shine">Governance</span>, for both teams.
            </b>{" "}
            The scanner finds emails, phone numbers and IDs, and you choose what each role sees.
          </p>
        </div>

        <div className="s-gov">
          <div className="s-gov__step">
            <span className="s-gov__n">01</span>
            <p className="s-gov__t">The owner labels a column once</p>
          </div>
          <Shot
            src="/product/governance.webp"
            width={2400}
            height={692}
            alt="Governance in Vyuham: the email and phone columns of the orders table, found by the scanner and labelled Confidential, shown partially to viewers and shared links."
          />

          <div className="s-gov__split">
            <div className="s-stack-md">
              <div className="s-gov__step">
                <span className="s-gov__n">02</span>
                <p className="s-gov__t">Each role reads the same rows differently</p>
              </div>
              <RoleLens />
            </div>
            <div className="s-stack-md">
              <div className="s-gov__step">
                <span className="s-gov__n">03</span>
                <p className="s-gov__t">The rule holds wherever data leaves</p>
              </div>
              <ol className="s-gov__list" data-animate data-stagger>
                {SURFACES.map((s) => (
                  <li key={s.title}>
                    <span className="s-gov__pip" aria-hidden />
                    <div>
                      <p className="s-gov__st">{s.title}</p>
                      <p className="s-gov__sd">{s.text}</p>
                    </div>
                    <span className="s-gov__state">{s.state ?? "Masked"}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>

        <div className="s-mt-3xl" data-animate>
          <FactRows points={SHARED} />
        </div>
      </div>
    </section>
  );
}
