import { useEffect, useRef, useState } from "react";

/** A film that plays only while on screen, and waits for the button when the visitor asks for less motion. */
export function useFilm() {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const stopped = useRef(false); // the visitor pressed pause: scrolling back mustn't start it again

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    stopped.current = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) el.pause();
        else if (!stopped.current) el.play().catch(() => {}); // refused (data saver): the poster and button stay
      },
      { threshold: 0.35 },
    );
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  function play() {
    stopped.current = false;
    void video.current?.play().catch(() => {});
  }

  function toggle() {
    const el = video.current;
    if (!el) return;
    if (el.paused) return play();
    stopped.current = true;
    el.pause();
  }

  return { video, playing, play, toggle, events: { onPlay: () => setPlaying(true), onPause: () => setPlaying(false) } };
}
