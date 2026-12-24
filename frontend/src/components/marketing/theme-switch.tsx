"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { flushSync } from "react-dom";

import "./theme-switch.css";

/** Dark or off-white, remembered on this device. The new theme opens as a circle from the button. */
export function ThemeSwitch() {
  const { resolvedTheme, setTheme, forcedTheme } = useTheme();
  if (forcedTheme) return null;

  const change = (e: React.MouseEvent<HTMLButtonElement>) => {
    const next = resolvedTheme === "light" ? "dark" : "light";
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return setTheme(next);
    const root = document.documentElement;
    const box = e.currentTarget.getBoundingClientRect();
    root.style.setProperty("--wipe-at", `${box.x + box.width / 2}px ${box.y + box.height / 2}px`);
    document.startViewTransition(() => {
      flushSync(() => setTheme(next));
      root.classList.remove("dark", "light");
      root.classList.add(next);
    });
  };
  // Both icons are in the page and CSS shows the right one, so the server doesn't need to know the theme
  return (
    <button type="button" className="s-theme" onClick={change} aria-label="Switch between dark and light">
      <Sun aria-hidden />
      <Moon aria-hidden />
    </button>
  );
}
