"use client";

import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { useState } from "react";

import { setBackgroundPaused, useOneButton } from "@/components/marketing/hero-motion";
import { useFilm } from "@/components/marketing/use-film";

/**
 * The launch film in the hero. Browsers only start a film by themselves when it is silent, so the sound has its own
 * button. Source: Vyuham_launch_film_40s.mp4, compressed to public/demo/launch-film.mp4 and launch-film-phone.mp4.
 */
export function HeroFilm() {
  const { video, playing, play, toggle, events } = useFilm();
  const [sound, setSound] = useState(false);
  const both = useOneButton(); // on a phone this button also pauses the background

  function togglePlay() {
    if (both && video.current) setBackgroundPaused(!video.current.paused);
    toggle();
  }

  function toggleSound() {
    const el = video.current;
    if (!el) return;
    el.muted = sound;
    setSound(!sound);
    if (!sound) {
      el.currentTime = 0; // the sound tells the story from its start
      play();
      if (both) setBackgroundPaused(false);
    }
  }

  return (
    <figure className="d-hero__shot">
      <div>
        <video
          ref={video}
          muted
          loop
          playsInline
          preload="none"
          poster="/demo/launch-film.webp"
          width={1600}
          height={900}
          aria-label="Vyuham launch film"
          aria-describedby="film-text"
          {...events}
        >
          <source media="(max-width: 40rem)" src="/demo/launch-film-phone.mp4" type="video/mp4" />
          <source src="/demo/launch-film.mp4" type="video/mp4" />
        </video>
      </div>
      <span className="d-film__keys">
        <button type="button" onClick={toggleSound} aria-label={sound ? "Turn the film’s sound off" : "Play the film with sound"}>
          {sound ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
        </button>
        <button type="button" onClick={togglePlay} aria-label={`${playing ? "Pause" : "Play"} ${both ? "all motion" : "the film"}`}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </button>
      </span>
      <figcaption>Vyuham in 40 seconds</figcaption>
      <p id="film-text" className="sr-only">
        The film asks whether your data and AI ecosystem had to be this complicated: too many platforms, disconnected tools, complex pipelines,
        unreliable data and rising costs. Vyuham then brings it together. It shows cleaning data, automating pipelines, analytics and dashboards on
        sample data, and marks machine learning models, AI apps and AI agents as coming soon. It ends with one connected ecosystem, at vyuham.online.
      </p>
    </figure>
  );
}
