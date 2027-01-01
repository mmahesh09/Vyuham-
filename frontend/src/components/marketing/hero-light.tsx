"use client";

import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

// Paper Shaders (Apache 2.0) runs the canvas; the drawing below is ours, so there is no badge to keep.
const ShaderMount = dynamic(() => import("@paper-design/shaders-react").then((m) => m.ShaderMount), { ssr: false });

/** A ribbon of grainy orange light. u_path 1 dips first, then rises; 2 is an arch over centred words. */
const RIBBON = `#version 300 es
precision highp float;
uniform float u_time;
uniform mediump vec2 u_resolution;
uniform float u_path;
out vec4 fragColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float path(float x) {
  float dip = 0.2 + 0.4 * pow(max(0.0, 1.0 - x / 0.3), 2.0) + 0.72 * pow(max(0.0, (x - 0.3) / 0.7), 1.35);
  float arch = 0.84 - 2.9 * pow(abs(x - 0.5), 2.2);
  float shape = u_path > 1.5 ? arch : dip;
  return shape + 0.022 * sin(x * 5.0 - u_time * 0.35) + 0.014 * sin(x * 9.0 + u_time * 0.22);
}

// One fold of the ribbon: a firm edge on one side, a long falloff on the other
float fold(float d, float width) {
  return d > 0.0 ? exp(-d * d / (width * width * 0.05)) : exp(d / (width * 0.62));
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  float aspect = u_resolution.x / u_resolution.y;
  float slope = (path(uv.x + 0.01) - path(uv.x - 0.01)) / (0.02 * aspect);
  float d = (uv.y - path(uv.x)) / sqrt(1.0 + slope * slope);
  float breathe = 0.5 + 0.5 * sin(uv.x * 4.0 + u_time * 0.3);

  float wide = fold(d, 0.34 + 0.08 * breathe);
  float mid = fold(d + 0.05 + 0.05 * breathe, 0.17);
  float core = fold(d + 0.015, 0.06 + 0.03 * breathe);

  float grain = hash(floor(gl_FragCoord.xy));
  float speck = mix(0.62, 1.3, grain);
  vec3 light = vec3(0.42, 0.09, 0.02) * wide * speck;
  light += vec3(0.72, 0.24, 0.04) * mid * mix(0.75, 1.15, grain);
  light += vec3(0.42, 0.3, 0.14) * core * mix(0.7, 1.1, grain);
  light *= u_path > 1.5 ? 0.85 : 0.35 + 0.65 * smoothstep(0.0, 0.75, uv.x);

  fragColor = vec4(vec3(0.039, 0.039, 0.043) + light + (grain - 0.5) / 160.0, 1.0);
}`;

/**
 * The library throws from an async effect, out of reach of error boundaries, so ask before mounting it. False too when
 * the browser would draw in software: that takes a whole processor core and makes the page stutter.
 */
export function hasWebGL2() {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return gl !== null;
}

/** Dark theme only; it holds still for people who prefer reduced motion. Without WebGL2 the plain background stays. */
function Ribbon({ path, className = "d-light" }: { path: 1 | 2; className?: string }) {
  const { resolvedTheme } = useTheme();
  const [speed, setSpeed] = useState<number | null>(null);
  useEffect(() => {
    if (hasWebGL2()) setSpeed(matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1);
  }, []);
  if (speed === null || resolvedTheme !== "dark") return null;
  return (
    <div className={className} aria-hidden>
      <ShaderMount
        style={{ width: "100%", height: "100%" }}
        fragmentShader={RIBBON}
        uniforms={{ u_path: path }}
        speed={speed}
        frame={4000}
        minPixelRatio={1}
        maxPixelCount={1600 * 900}
      />
    </div>
  );
}

export const ClosingLight = () => <Ribbon path={1} />;
export const ArchLight = () => <Ribbon path={2} className="s-arch" />;
