/* Flat drawings for the homepage: plain shapes in the theme's own colours, no shading or perspective.
 * Colours and motion are in light-home.css (.v-*); `--i` orders the pieces. */

const at = (i: number) => ({ "--i": i }) as React.CSSProperties;

/** Rows leave the database for the workspace; nothing goes back. */
export function ReadOnlyArt() {
  return (
    <svg viewBox="0 0 480 200" className="v-art" aria-hidden>
      {[44, 84, 124].map((y) => (
        <g key={y}>
          <rect className="v-tile" x="32" y={y} width="120" height="32" rx="8" />
          <circle className="v-dot" cx="52" cy={y + 16} r="4" />
          <rect className="v-mute" x="66" y={y + 13} width="66" height="6" rx="3" />
        </g>
      ))}
      <path className="v-line" d="M152 100H312" />
      {[0, 1, 2].map((i) => (
        <rect key={i} className="v-orange v-send" style={at(i)} x="152" y="94" width="18" height="12" rx="4" />
      ))}
      <rect className="v-tile" x="312" y="36" width="136" height="128" rx="12" />
      {[34, 58, 46, 84].map((h, i) => (
        <rect key={h} className={i === 3 ? "v-orange v-grow" : "v-soft v-grow"} style={at(i)} x={332 + i * 25} y={146 - h} width="17" height={h} rx="4" />
      ))}
      <rect className="v-ink" x="208" y="78" width="44" height="44" rx="12" />
      <path className="v-cut" d="M223 99v-5a7 7 0 0 1 14 0v5M220 99h20v12h-20z" />
    </svg>
  );
}

/** The three things checked before a query runs. */
export function CheckedArt() {
  return (
    <svg viewBox="0 0 480 200" className="v-art" aria-hidden>
      {(
        [
          ["Column", "channel"],
          ["Filter", "status is paid"],
          ["Date", "November 2026"],
        ] as const
      ).map(([kind, value], i) => (
        <g key={kind}>
          <rect className="v-tile" x="60" y={26 + i * 52} width="360" height="44" rx="10" />
          <text className="v-label" x="80" y={53 + i * 52}>
            {kind}
          </text>
          <text className="v-text" x="160" y={53 + i * 52}>
            {value}
          </text>
          <circle className="v-orange v-pop" style={at(i)} cx="394" cy={48 + i * 52} r="11" />
          <path className="v-tick" style={at(i)} pathLength={1} d={`M389 ${48 + i * 52}l4 4 7-8`} />
        </g>
      ))}
    </svg>
  );
}

/** A drafted pipeline that turns solid once Approve is pressed. */
export function ApproveArt() {
  return (
    <svg viewBox="0 0 480 200" className="v-art" aria-hidden>
      <path className="v-line v-line--dash" d="M60 66H420" />
      <path className="v-wire" pathLength={1} d="M60 66H420" />
      {["Read", "Clean", "Check", "Save"].map((name, i) => (
        <g key={name}>
          <rect className="v-tile" x={36 + i * 108} y="44" width="84" height="44" rx="10" />
          <text className="v-text v-text--mid" x={78 + i * 108} y="71">
            {name}
          </text>
        </g>
      ))}
      <g className="v-press">
        <rect className="v-orange" x="170" y="120" width="140" height="46" rx="12" />
        <text className="v-on v-text--mid" x="240" y="148">
          Approve
        </text>
      </g>
    </svg>
  );
}

/** One column covered for this role; the rest stays readable. */
export function MaskedArt() {
  return (
    <svg viewBox="0 0 480 200" className="v-art" aria-hidden>
      <rect className="v-tile" x="60" y="20" width="360" height="160" rx="12" />
      <path className="v-line" d="M60 60H420M60 100H420M60 140H420" />
      {["Name", "Asha Rao", "Vikram N", "Meera K"].map((t, i) => (
        <text key={t} className={i ? "v-text" : "v-label"} x="80" y={45 + i * 40}>
          {t}
        </text>
      ))}
      <text className="v-label" x="270" y="45">
        Phone
      </text>
      {[0, 1, 2].map((r) => (
        <g key={r} className="v-cover" style={at(r)}>
          <rect className="v-orange" x="262" y={68 + r * 40} width="138" height="24" rx="6" />
          {[0, 1, 2, 3, 4, 5].map((c) => (
            <circle key={c} className="v-on" cx={284 + c * 19} cy={80 + r * 40} r="3.5" />
          ))}
        </g>
      ))}
    </svg>
  );
}
