/** The part of a screenshot shown on phones, in the image's own pixels. */
export type Crop = { x: number; y: number; w: number; h: number };

/** CSS variables for `.s-crop` (site.css): on phones the frame shows only `crop`, enlarged, in space reserved by its shape. */
export function cropStyle(crop: Crop, imageWidth: number): React.CSSProperties {
  return { "--cx": crop.x, "--cy": crop.y, "--cw": crop.w, "--ch": crop.h, "--iw": imageWidth } as React.CSSProperties;
}

/** The width the whole image is drawn at on phones, for `sizes`. */
export const cropSizes = (crop: Crop, imageWidth: number) => `(max-width: 640px) ${Math.round((imageWidth / crop.w) * 92)}vw`;
