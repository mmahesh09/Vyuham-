"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import DotField from "@/components/kokonutui/dot-field";
import { ParticlesBackground } from "@/components/marketing/particles-background";

/**
 * What the hero's clouds fade into: drifting particles, then a field of dots that ripples under the pointer, then the
 * plain page. It wraps the sections it sits behind, so a swipe across them reaches the dots. The masks are in light-home.css.
 */
export function HomeBackdrop({ children }: { children: React.ReactNode }) {
  const { resolvedTheme } = useTheme();
  const [count, setCount] = useState(0);
  useEffect(() => setCount(window.matchMedia("(max-width: 40rem)").matches ? 24 : 60), []);

  return (
    <DotField className="d-field" spacing={24}>
      {count > 0 && (
        <>
          <ParticlesBackground className="d-dust" quantity={count} size={0.6} vy={-0.06} color={resolvedTheme === "light" ? "#3f3f46" : "#e4e4e7"} />
          <ParticlesBackground className="d-dust" quantity={count / 12} size={0.8} vy={-0.06} color="#f76b15" />
        </>
      )}
      <div className="d-field__in">{children}</div>
    </DotField>
  );
}
