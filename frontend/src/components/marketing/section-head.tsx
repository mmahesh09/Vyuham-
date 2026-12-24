import "./section-head.css";

/**
 * A homepage section's opening: a short orange label, the heading, and one intro paragraph beside it.
 * The heading reveals with HeadlineReveal; a <Key> phrase, used on one or two headings only, turns orange and is underlined as it lands, and the
 * intro rises in just after (see section-head.css). Everything is visible without JS and with reduced motion.
 */
export function SectionHead({
  id,
  label,
  children,
  body,
}: {
  id: string;
  /** Sentence case, a word or two: what this section is about. */
  label: string;
  /** The heading text; a page wraps at most one or two key phrases in <Key>. */
  children: React.ReactNode;
  body?: React.ReactNode;
}) {
  return (
    <div className="s-head s-head--home" data-animate>
      <div>
        <p className="s-label">{label}</p>
        <h2 id={id} className="s-h2">
          {children}
        </h2>
      </div>
      {body && <p className="s-body s-head__body">{body}</p>}
    </div>
  );
}

/** The phrase a heading turns on, set in the accent with an underline that draws in. */
export function Key({ children }: { children: React.ReactNode }) {
  return <span className="s-key">{children}</span>;
}
