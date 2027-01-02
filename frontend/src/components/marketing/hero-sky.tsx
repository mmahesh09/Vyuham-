"use client";

import { Pause, Play } from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { hasWebGL2 } from "@/components/marketing/hero-light";
import { setBackgroundPaused, useBackgroundPaused } from "@/components/marketing/hero-motion";

const ShaderMount = dynamic(() => import("@paper-design/shaders-react").then((m) => m.ShaderMount), { ssr: false });

/** The picture, moving: the clouds billow, light runs up the three streaks, and characters flicker on the
 *  picture's own grid. Positions are measured from hero-clouds.webp (2560 x 1292): change the file, measure again. */
const SKY = `#version 300 es
precision highp float;
uniform float u_time;
uniform mediump vec2 u_resolution;
uniform sampler2D u_image;
out vec4 fragColor;

const vec2 SIZE = vec2(2560.0, 1292.0);
const float LOOP = 9.0;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// x: how far along the streak (0 to 1), y: distance from it in picture pixels
vec2 along(vec2 p, vec2 a, vec2 b) {
  vec2 d = b - a;
  float s = dot(p - a, d) / dot(d, d);
  return vec2(s, length(p - a - d * clamp(s, 0.0, 1.0)));
}

// A point of light with a tail behind it, then a pause before the next one
float runner(vec2 at, float seconds, float start) {
  float behind = fract(u_time / seconds + start) * 1.7 - 0.2 - at.x;
  float shape = behind > 0.0 ? exp(-behind * 7.0) : exp(behind * 90.0);
  return shape * smoothstep(0.0, 0.08, at.x) * smoothstep(1.0, 0.94, at.x);
}

void main() {
  // Same framing as the still picture under it: object-fit cover, anchored bottom right
  vec2 uv = vec2(gl_FragCoord.x / u_resolution.x, 1.0 - gl_FragCoord.y / u_resolution.y);
  float ratio = u_resolution.x / u_resolution.y * SIZE.y / SIZE.x;
  uv = 1.0 - (1.0 - uv) * vec2(min(1.0, ratio), min(1.0, 1.0 / ratio));
  vec2 p = uv * SIZE;

  vec2 one = along(p, vec2(890, 828), vec2(2165, 459));
  vec2 two = along(p, vec2(1290, 841), vec2(2025, 632));
  vec2 three = along(p, vec2(1040, 965), vec2(1975, 703));

  // The clouds move and the streaks hold still
  float still = 1.0 - smoothstep(30.0, 150.0, min(one.y, min(two.y, three.y)));
  vec2 q = p / 330.0;
  vec2 flow = vec2(noise(q + vec2(0.0, u_time * 0.03)) - 0.42, noise(q + vec2(31.0, -u_time * 0.03)) - 0.72);
  flow *= vec2(58.0, 46.0) * (1.0 - still) / SIZE;

  // Two copies half a loop apart: each one resets while the other is showing
  float a = fract(u_time / LOOP), b = fract(u_time / LOOP + 0.5);
  vec3 color = mix(texture(u_image, uv - flow * (a - 0.5)).rgb, texture(u_image, uv - flow * (b - 0.5)).rgb, abs(2.0 * a - 1.0));

  // Characters: what stands out from its surroundings in the still picture is a glyph, so only that lights up
  vec2 cell = floor((p + vec2(0.0, 52.0)) / vec2(10.8, 18.0));
  vec2 near = vec2(5.4, 0.0) / SIZE, below = vec2(0.0, 9.0) / SIZE;
  vec3 here = texture(u_image, uv).rgb;
  vec3 around = 0.25 * (texture(u_image, uv + near).rgb + texture(u_image, uv - near).rgb + texture(u_image, uv + below).rgb + texture(u_image, uv - below).rgb);
  float glyph = smoothstep(0.03, 0.16, dot(here - around, vec3(0.299, 0.587, 0.114)));
  float seed = hash(cell);
  float flick = pow(0.5 + 0.5 * sin(u_time * (0.7 + seed * 1.6) + seed * 40.0), 4.0);
  float patches = smoothstep(0.35, 0.7, noise(cell * vec2(0.06, 0.1) + vec2(u_time * 0.16, 0.0)));
  color += here * glyph * flick * patches * 0.7;

  float run = runner(one, 7.0, 0.1) * exp(-one.y * one.y / 14.0) + runner(two, 9.0, 0.55) * exp(-two.y * two.y / 20.0) + runner(three, 6.0, 0.8) * exp(-three.y * three.y / 14.0);
  color += vec3(0.85, 0.95, 0.9) * run;

  fragColor = vec4(color, 1.0);
}`;

/** Safari has no requestIdleCallback. */
const whenIdle = (run: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(run, { timeout: 4000 }) : setTimeout(run, 1500));

/** The sky shows in the dark theme only. The still picture paints first and stays for reduced motion or a browser without
 *  WebGL2. It is the largest thing on a phone's first screen, so it is preloaded, and the clouds start to move once the page
 *  has finished its own work. The button also stops the rings and the
 *  logo row (light-home.css); on a phone the film's button does all of it (hero-motion.ts). */
export function HeroSky() {
  const { resolvedTheme } = useTheme();
  const [uniforms, setUniforms] = useState<{ u_image: string } | null>(null);
  const paused = useBackgroundPaused();
  useEffect(() => () => setBackgroundPaused(false), []); // the page starts moving again on the next visit
  return (
    <>
      <div className="d-sky" aria-hidden>
        <Image
          src="/product/hero-clouds.webp"
          alt=""
          fill
          priority
          sizes="(max-width: 40rem) 780px, 100vw"
          onLoad={(e) => {
            // The file the browser already picked, so the animation downloads nothing more
            const src = e.currentTarget.currentSrc;
            if (!matchMedia("(prefers-reduced-motion: reduce)").matches && hasWebGL2()) whenIdle(() => setUniforms((now) => now ?? { u_image: src }));
          }}
        />
        {uniforms && resolvedTheme === "dark" && (
          <ShaderMount className="d-sky__move" fragmentShader={SKY} uniforms={uniforms} speed={paused ? 0 : 1} minPixelRatio={1} maxPixelCount={1920 * 1080} />
        )}
      </div>
      <button type="button" className="d-pause" data-paused={paused || undefined} aria-label={paused ? "Play background motion" : "Pause background motion"} onClick={() => setBackgroundPaused(!paused)}>
        {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
      </button>
    </>
  );
}
