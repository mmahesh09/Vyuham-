"use client";

import { useEffect, useRef, useState } from "react";

import { Floor } from "@/components/marketing/apple-backdrop";

import "./apple-film.css";

/** Top to bottom, as they sit in the film; `--y` in apple-film.css lines each name up with its layer. */
const LAYERS = [
  { name: "Ask", text: "Answers in plain English" },
  { name: "Gold", text: "Totals you can trust" },
  { name: "Silver", text: "Rows, cleaned" },
  { name: "Bronze", text: "Rows, as they arrive" },
];

/**
 * The hero's object: a seamless 8-second loop rendered in Blender on pure black, so it needs no transparency.
 * It plays only while on screen, never by itself under prefers-reduced-motion, and can always be paused.
 */
export function HeroFilm() {
  const video = useRef<HTMLVideoElement>(null);
  const paused = useRef(false);
  const [playing, setPlaying] = useState(false);
  // No button until there is a film to control: without the file, the poster is simply a picture
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (v.readyState > 0) setReady(true);
    paused.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) v.pause();
      // A browser may refuse (battery saver): the poster stays, and the button still works
      else if (!paused.current) v.play().catch(() => {});
    });
    seen.observe(v);
    return () => seen.disconnect();
  }, []);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    paused.current = !v.paused;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  return (
    <div className="a-film">
      <div className="a-film__stage">
        <Floor field="hero" pulses />
        <video
          ref={video}
          width={760}
          height={880}
          poster="/product/layers-poster.webp"
          muted
          loop
          playsInline
          preload="metadata"
          aria-hidden
          onLoadedMetadata={() => setReady(true)}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        >
          <source src="/product/layers.mp4" type="video/mp4" />
        </video>
        <button type="button" hidden={!ready} className="a-film__toggle" onClick={toggle} aria-label={playing ? "Pause animation" : "Play animation"}>
          <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden>
            <path d={playing ? "M4 3h3v10H4zM9 3h3v10H9z" : "M5 3l8 5-8 5z"} />
          </svg>
        </button>
      </div>
      <ul className="a-film__layers">
        {LAYERS.map((l) => (
          <li key={l.name}>
            <b>{l.name}</b> <span>{l.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
