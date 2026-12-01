/**
 * Section label: mono, uppercase, with an optional chapter number in the brand colour (01, 02…).
 * A span, so it can also sit inside a heading.
 */
export function Chapter({ n, children, className = "" }: { n?: number; children: React.ReactNode; className?: string }) {
  return (
    <span className={`chapter ${className}`}>
      {n !== undefined && <span className="chapter-n">{String(n).padStart(2, "0")}</span>}
      {n !== undefined && <span aria-hidden className="h-px w-6 bg-line-strong" />}
      {children}
    </span>
  );
}
