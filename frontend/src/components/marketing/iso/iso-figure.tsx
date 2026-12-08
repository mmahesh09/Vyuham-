import { FIGURES, type FigureName } from "./figures.generated";
import { IsoStage } from "./iso-stage";

import "./iso.css";

/**
 * One isometric figure (built by scripts/iso/build.mjs with the anatomy kit) in its card: the figure number
 * and title above, the hint and the live readout below, keys and a caption under the card.
 */
export function IsoFigure({
  name,
  fig,
  title,
  hint = "Tap to step through",
  keys,
  caption,
  className,
}: {
  name: FigureName;
  fig: string;
  title: string;
  hint?: string;
  keys?: { lit?: boolean; label: string }[];
  caption?: string;
  className?: string;
}) {
  const { src, width, height, label, steps } = FIGURES[name];
  return (
    <figure className={`iso iso-figure ${className ?? ""}`} data-theme="dark">
      <div className="iso-card">
        <p className="iso-card__fig">{fig}</p>
        <p className="iso-card__title">{title}</p>
        <IsoStage steps={steps} label={title} src={src} width={width} height={height} description={label} />
        <p className="iso-card__hint">{hint}</p>
        <p className="iso-card__readout" data-readout aria-hidden>
          {steps[0].readout}
        </p>
      </div>
      {(keys || caption) && (
        <figcaption className="iso-figure__under">
          {keys && (
            <ul className="iso-keys">
              {keys.map((k) => (
                <li key={k.label} data-lit={k.lit || undefined}>
                  {k.label}
                </li>
              ))}
            </ul>
          )}
          {caption && <p className="s-caption">{caption}</p>}
        </figcaption>
      )}
    </figure>
  );
}
