"use client";

import { useState } from "react";

/** A company's logo, or its name in text when the image can't be loaded. */
export function TrustedCompanyLogo({ name, src }: { name: string; src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="tco__word">{name}</span>;
  return (
    // An SVG or a small file from our own API: next/image has nothing to resize.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // It can fail before React is listening, so look once more when it arrives
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailed(true);
      }}
      src={src}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
