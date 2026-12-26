"use client";

import { BarChart3, BrainCircuit, Workflow } from "lucide-react";
import { useEffect, useState } from "react";

/** The three services, in page order. Each id is the panel's own (light-home.tsx). */
const TABS = [
  { id: "data-analytics", label: "Data analytics", icon: BarChart3 },
  { id: "data-engineering", label: "Data engineering", icon: Workflow },
  { id: "machine-learning", label: "Machine learning", icon: BrainCircuit },
];

/** Stays beside the panels while they scroll and marks the one being read. */
export function FeatureRail() {
  const [active, setActive] = useState(TABS[0].id);
  useEffect(() => {
    const panels = TABS.map(({ id }) => document.getElementById(id)).filter((el) => el !== null);
    // Fires as a panel enters or leaves the top half of the screen; the last one that has reached it is the current one
    const observer = new IntersectionObserver(
      () => {
        const reached = panels.filter((el) => el.getBoundingClientRect().top < window.innerHeight / 2);
        setActive((reached.at(-1) ?? panels[0]).id);
      },
      { rootMargin: "0px 0px -50% 0px" },
    );
    panels.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return (
    <nav aria-label="Services" className="d-rail">
      {TABS.map(({ id, label, icon: Icon }) => (
        <a key={id} href={`#${id}`} aria-current={id === active ? "true" : undefined}>
          <Icon aria-hidden />
          {label}
        </a>
      ))}
    </nav>
  );
}
