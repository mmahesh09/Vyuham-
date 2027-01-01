import { ImageResponse } from "next/og";

import { LOGO_PIECES, LOGO_VIEW_BOX } from "@/components/layout/logo-shapes";

// The share image for the homepage and the marketing pages that don't set their own (link previews on
// LinkedIn, WhatsApp, X…). Blog posts override it with their own title.
export const alt = "Vyuham: the unified enterprise data and AI platform. One platform. Your data. Your infrastructure. Your intelligence.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const FACTS = ["Data Engineering", "Analytics & BI", "AI", "Automation", "Operations", "Governance"];

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "#0c0a09",
          color: "#f4f1ee",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <svg width="56" height="56" viewBox={LOGO_VIEW_BOX}>
              <defs>
                {LOGO_PIECES.map((piece) => (
                  <linearGradient
                    key={piece.key}
                    id={piece.key}
                    gradientUnits="userSpaceOnUse"
                    x1={piece.from[0]}
                    y1={piece.from[1]}
                    x2={piece.to[0]}
                    y2={piece.to[1]}
                  >
                    {piece.stops.map(([offset, color]) => (
                      <stop key={offset} offset={offset} stopColor={color} />
                    ))}
                  </linearGradient>
                ))}
              </defs>
              {LOGO_PIECES.map((piece) => (
                <path key={piece.key} d={piece.d} fill={`url(#${piece.key})`} />
              ))}
            </svg>
            <div style={{ fontSize: 34, fontWeight: 600, letterSpacing: -1 }}>Vyuham</div>
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "#ff9a3d" }}>
            Unified data and AI platform
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 76, fontWeight: 600, lineHeight: 1.02, letterSpacing: -3 }}>
          <div style={{ display: "flex", color: "#8a827b" }}>One platform. Your data.</div>
          <div style={{ display: "flex" }}>Your infrastructure.</div>
          <div style={{ display: "flex" }}>Your intelligence.</div>
        </div>
        <div style={{ display: "flex", gap: 14, borderTop: "1px solid #2a2522", paddingTop: 28 }}>
          {FACTS.map((fact) => (
            <div key={fact} style={{ display: "flex", fontSize: 21, color: "#aaa29b", border: "1px solid #3a3430", borderRadius: 6, padding: "7px 14px" }}>
              {fact}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
