"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import SlideTextButton from "@/components/kokonutui/slide-text-button";

import "./home-demo.css";

/**
 * Below the hero: the interactive demo on /try, recorded. Its source is docs/demo/homepage-video (HyperFrames).
 * It plays only while on screen, and waits for the button when the visitor asks for less motion.
 */
export function HomeDemo() {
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

  function toggle() {
    const el = video.current;
    if (!el) return;
    stopped.current = !el.paused;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }

  return (
    <section id="demo" aria-labelledby="demo-title" className="d-sec hd">
      <div className="hd-head">
        <h2 id="demo-title" className="d-h2">
          One question, and the proof behind it
        </h2>
        <div>
          <p className="d-lead">A recording of our interactive demo on a sample shop’s orders. Fixed rules read the question, with no AI model involved.</p>
          <SlideTextButton place="home-demo" href="/try" text="Try it yourself" animateIn={false} className="d-btn tracking-normal md:min-w-0" />
        </div>
      </div>
      <div className="hd-film">
        <video
          ref={video}
          muted
          loop
          playsInline
          preload="none"
          poster="/demo/home-demo.webp"
          width={1920}
          height={1080}
          aria-label="Product demo, without sound"
          aria-describedby="demo-text"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        >
          <source src="/demo/home-demo.mp4" type="video/mp4" />
        </video>
        <button type="button" onClick={toggle} aria-label={playing ? "Pause the demo" : "Play the demo"}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </button>
      </div>
      <p id="demo-text" className="sr-only">
        Someone asks which channel brings the most revenue. The answer is direct, with 3.2M, 41% of the total. They open the 2,305 orders behind that
        figure, read the matching SQL, and see that all five checks on the answer passed.
      </p>
    </section>
  );
}
