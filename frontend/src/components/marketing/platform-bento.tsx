import { BarChart3, BellRing, Code2, Database, FileSpreadsheet, FileText, MessageSquareText, TrendingUp, Workflow, type LucideIcon } from "lucide-react";

import { LogoMark } from "@/components/layout/logo";
import { Seen } from "@/components/marketing/seen";

import "./platform-bento.css";

/*
 * The whole platform in four cards, drawn as one wiring diagram: grey wires, an orange pulse running along each.
 * Drawn in SVG so the labels scale with the wires. The +25% is the sample workspace's own (872.5K to 1.1M).
 */

/** A wire with a pulse travelling along it, from the start of the path to its end. */
function Wire({ d, i = 0 }: { d: string; i?: number }) {
  return (
    <>
      <path className="b-wire" d={d} />
      <path className="b-pulse" d={d} pathLength={100} style={{ "--i": i } as React.CSSProperties} />
    </>
  );
}

function Chip({ x, y, w, icon: Icon, children, hot }: { x: number; y: number; w: number; icon?: LucideIcon; children: string; hot?: boolean }) {
  return (
    <g transform={`translate(${x - w / 2} ${y - 16})`} className={hot ? "b-chip b-chip--hot" : "b-chip"}>
      <rect width={w} height={32} rx={16} />
      {Icon ? <Icon x={12} y={8} width={16} height={16} strokeWidth={1.75} /> : (
        <svg x={11} y={7} width={18} height={18}>
          <LogoMark className="b-full" />
        </svg>
      )}
      <text x={35} y={21}>
        {children}
      </text>
    </g>
  );
}

function SourcesArt() {
  return (
    <svg viewBox="0 0 372 530" className="b-art" aria-hidden>
      <Wire d="M90 34V112Q90 122 98 129L178 197Q186 204 186 214V240" />
      <Wire d="M282 34V112Q282 122 274 129L194 197Q186 204 186 214V240" i={1} />
      <Wire d="M186 256V350" i={2} />
      {[62, 98, 134].map((r) => (
        <path key={r} className="b-arc" d={`M${186 - r * 0.92} ${496 - r * 0.39}A${r} ${r} 0 0 1 ${186 + r * 0.92} ${496 - r * 0.39}`} />
      ))}
      <Chip x={90} y={34} w={118} icon={Database}>Databases</Chip>
      <Chip x={282} y={34} w={82} icon={FileSpreadsheet}>Files</Chip>
      <Chip x={186} y={246} w={110} hot>Vyuham</Chip>
      <Chip x={186} y={358} w={132} icon={BarChart3}>Dashboards</Chip>
      <Chip x={78} y={418} w={116} icon={MessageSquareText}>Questions</Chip>
      <Chip x={294} y={418} w={88} icon={BellRing}>Alerts</Chip>
      <Chip x={62} y={494} w={74} icon={Code2}>SQL</Chip>
      <Chip x={308} y={494} w={98} icon={FileText}>Reports</Chip>
      <svg x={160} y={466} width={52} height={52}>
        <LogoMark className="b-full" />
      </svg>
    </svg>
  );
}

function ScheduleArt() {
  return (
    <svg viewBox="0 0 372 178" className="b-art" aria-hidden>
      <Wire d="M100 0V26Q100 34 106 40L166 98Q172 104 172 112V140" />
      <Wire d="M272 0V26Q272 34 266 40L206 98Q200 104 200 112V140" i={1} />
      <Wire d="M0 72H26Q34 72 40 78L104 139Q110 145 118 145H130" i={2} />
      <Wire d="M372 72H346Q338 72 332 78L268 139Q262 145 254 145H242" i={3} />
      <Chip x={186} y={145} w={146} icon={Workflow} hot>Daily revenue</Chip>
    </svg>
  );
}

function TrendArt() {
  return (
    <svg viewBox="0 0 372 178" className="b-art" aria-hidden>
      <path className="b-wire" d="M0 160L86 74Q92 68 100 68H214Q222 68 228 62L290 0" />
      <path className="b-wire" d="M0 160H262Q270 160 276 154L348 82Q354 76 362 76H372" />
      <path className="b-line" d="M88 160L178 98Q184 94 192 94H268Q276 94 282 88L372 4" pathLength={1} />
      <path className="b-drop" d="M246 94V160" />
      <circle className="b-dot" cx={246} cy={94} r={6} />
      <Chip x={246} y={62} w={164} icon={TrendingUp}>+25% on October</Chip>
    </svg>
  );
}

/** The four roles a person can have in a workspace (backend/app/permissions.py). */
const ROLES = [
  { x: 104, y: 150, initials: "AR", role: "Owner" },
  { x: 294, y: 96, initials: "VN", role: "Admin" },
  { x: 286, y: 402, initials: "MK", role: "Data engineer" },
  { x: 78, y: 440, initials: "KS", role: "Viewer" },
];

function TeamArt() {
  return (
    <svg viewBox="0 0 372 530" className="b-art" aria-hidden>
      <Wire d="M0 40H22Q30 40 36 46L98 108Q104 114 104 122V212Q104 220 110 226L134 250Q140 256 148 256H160" />
      <Wire d="M372 60H314Q306 60 300 66Q294 72 294 80V200Q294 208 288 214L252 250Q246 256 238 256H212" i={1} />
      <Wire d="M176 240V176Q176 168 170 162L112 104" i={2} />
      <Wire d="M196 240V176Q196 168 202 162L262 102Q268 96 268 88V0" i={3} />
      <Wire d="M160 276H128Q120 276 114 282L84 312Q78 318 78 326V462Q78 470 72 476L44 504Q38 510 30 510H0" i={2} />
      <Wire d="M212 276H244Q252 276 258 282L280 304Q286 310 286 318V420Q286 428 292 434L344 486Q350 492 358 492H372" i={0} />
      <Wire d="M176 292V350Q176 358 170 364L126 408Q120 414 120 422V530" i={1} />
      <Wire d="M196 292V350Q196 358 202 364L226 388Q232 394 232 402V530" i={3} />
      <rect className="b-hub" x={158} y={238} width={56} height={56} rx={14} />
      <svg x={170} y={250} width={32} height={32}>
        <LogoMark className="b-full" />
      </svg>
      {ROLES.map(({ x, y, initials, role }) => (
        <g key={role} className="b-person">
          <circle cx={x} cy={y} r={23} />
          <text x={x} y={y + 5}>{initials}</text>
          <rect x={x - role.length * 3.9 - 10} y={y + 28} width={role.length * 7.8 + 20} height={24} rx={8} />
          <text x={x} y={y + 45} className="b-role">{role}</text>
        </g>
      ))}
    </svg>
  );
}

export function PlatformBento() {
  return (
    <section id="platform" aria-labelledby="platform-title" className="d-sec">
      <div className="d-head">
        <h2 id="platform-title" className="d-h2">
          Everything your data needs, in one platform
        </h2>
      </div>
      <Seen className="b-grid">
        <article className="b-card b-card--tall">
          <h3 className="d-h4">Bring in what you have</h3>
          <p>Connect a database or drop in a file. Everyone works from the same tables.</p>
          <SourcesArt />
        </article>
        <article className="b-card b-card--low">
          <ScheduleArt />
          <h3 className="d-h4">Pipelines that run themselves</h3>
          <p>By the hour, by the day, or as soon as another one finishes.</p>
        </article>
        <article className="b-card b-card--low">
          <TrendArt />
          <h3 className="d-h4">See what moved, and why</h3>
          <p>Charts compare with the last period. The Why panel shows what drove the change.</p>
        </article>
        <article className="b-card b-card--tall">
          <h3 className="d-h4">Give each role its own view</h3>
          <p>Hide or mask a column for anyone who shouldn’t see it.</p>
          <TeamArt />
        </article>
      </Seen>
    </section>
  );
}
