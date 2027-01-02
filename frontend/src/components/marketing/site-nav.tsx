"use client";

import { NavigationMenu } from "@base-ui/react/navigation-menu";
import type { BaseUIEvent } from "@base-ui/react/types";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";

import { Logo } from "@/components/layout/logo";
import { NavFigure } from "@/components/marketing/nav-figure";
import { ThemeSwitch } from "@/components/marketing/theme-switch";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { StatusBadge } from "@/components/ui/status-badge";
import { MENUS, menuFor, type NavMenu } from "@/content/navigation";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import "./site-nav.css";

/** What a menu opens to: its pages side by side, then one link to all of them. */
function MenuPanel({ menu: { items = [], all } }: { menu: NavMenu }) {
  return (
    <div className="n-panel">
      <ul style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map(({ name, text, href, figure, feature }) => (
          <li key={name}>
            <NavigationMenu.Link closeOnClick render={<Link href={href} />} className="n-card">
              <NavFigure kind={figure} />
              <span className="n-name">
                {name} {feature && <StatusBadge feature={feature} />}
              </span>
              <span className="n-text">{text}</span>
            </NavigationMenu.Link>
          </li>
        ))}
      </ul>
      {all && (
        <NavigationMenu.Link closeOnClick render={<Link href={all.href} />} className="n-all">
          {all.name} <ArrowRight aria-hidden />
        </NavigationMenu.Link>
      )}
    </div>
  );
}

const REST = 80, CLOSE = 400;

/**
 * Menus that open on hover without closing on the way to a card. The library switches the moment the pointer touches
 * another name, so its own hover is off: here the pointer has to rest on a name, which then counts as a click on it.
 * A real click holds the menu open: the pointer can leave, and a second click, Escape or a click outside closes it.
 */
function useHoverIntent() {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const byHover = useRef(false); // the click being handled is ours, from resting on a name
  const held = useRef(false);
  const shut = useRef(false); // closed by hand: the pointer resting on the name doesn't open it again until it has left
  const later = (ms: number, run: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(run, ms);
  };
  useEffect(() => {
    const el = root.current;
    const stop = (e: Event) => e.stopPropagation();
    for (const type of ["mouseenter", "mouseleave"]) el?.addEventListener(type, stop, true);
    return () => {
      window.clearTimeout(timer.current);
      for (const type of ["mouseenter", "mouseleave"]) el?.removeEventListener(type, stop, true);
    };
  }, []);
  // The library closes on Escape only while the focus is in the panel, and after a click it is still on the name
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.activeElement?.closest(".n-popup")) return;
      window.clearTimeout(timer.current);
      held.current = false;
      shut.current = true;
      setOpen(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const leave = (e: PointerEvent) => e.pointerType === "mouse" && !held.current && later(CLOSE, () => setOpen(null));
  const own = (e: BaseUIEvent<MouseEvent>) => e.preventBaseUIHandler();

  return {
    open,
    root,
    change: (next: string | null, { reason }: NavigationMenu.Root.ChangeEventDetails) => {
      window.clearTimeout(timer.current);
      const closes = next === null && (reason !== "trigger-press" || held.current);
      held.current = !closes && !byHover.current;
      if (closes) shut.current = true;
      if (next !== null || closes) setOpen(next);
    },
    trigger: (name: string) => ({
      onMouseEnter: own,
      onMouseMove: own,
      onMouseLeave: own,
      onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
        if (e.pointerType !== "mouse" || held.current || shut.current) return;
        const el = e.currentTarget;
        if (open === name) return window.clearTimeout(timer.current);
        later(REST, () => {
          byHover.current = true;
          el.click();
          byHover.current = false;
        });
      },
      onPointerEnter: () => void (shut.current = false),
      onPointerLeave: leave,
    }),
    // Over and out, not enter and leave: React doesn't send those to a panel in a portal
    panel: { onPointerOver: () => window.clearTimeout(timer.current), onPointerOut: leave },
  };
}

/** The links in the bar. The menus share one panel, as wide as the bar, which resizes as you move between them. */
function DesktopNav({ pathname, bar }: { pathname: string; bar: RefObject<HTMLElement | null> }) {
  const here = menuFor(pathname);
  const hover = useHoverIntent();
  return (
    <NavigationMenu.Root ref={hover.root} value={hover.open} onValueChange={hover.change} aria-label="Main" className="s-nav__links max-[64rem]:hidden">
      <NavigationMenu.List className="flex items-center">
        {MENUS.map((menu) => menu.href ? (
          <NavigationMenu.Item key={menu.label}>
            <NavigationMenu.Link render={<Link href={menu.href} />} active={pathname === menu.href} className="s-nav__link" data-here={menu.label === here || undefined}>
              {menu.label}
            </NavigationMenu.Link>
          </NavigationMenu.Item>
        ) : (
          <NavigationMenu.Item key={menu.label} value={menu.label}>
            <NavigationMenu.Trigger {...hover.trigger(menu.label)} className="s-nav__link gap-1" data-here={menu.label === here || undefined}>
              {menu.label}
              <NavigationMenu.Icon className="n-chevron">
                <ChevronDown className="size-3.5" aria-hidden />
              </NavigationMenu.Icon>
            </NavigationMenu.Trigger>
            <NavigationMenu.Content className="n-content">
              <MenuPanel menu={menu} />
            </NavigationMenu.Content>
          </NavigationMenu.Item>
        ))}
      </NavigationMenu.List>
      <NavigationMenu.Portal>
        <NavigationMenu.Positioner anchor={bar} sideOffset={8} collisionPadding={0} className="n-positioner">
          <NavigationMenu.Popup className="site n-popup" {...hover.panel}>
            <NavigationMenu.Viewport className="n-viewport" />
          </NavigationMenu.Popup>
        </NavigationMenu.Positioner>
      </NavigationMenu.Portal>
    </NavigationMenu.Root>
  );
}

/** One entry on phones and tablets: a large row that opens to its pages, or leads straight to its own. Opening one closes the last. */
function MobileGroup({ menu: { label, href: own, items = [], all }, open, pathname }: { menu: NavMenu; open: boolean; pathname: string }) {
  if (own)
    return (
      <Link href={own} className="n-row" aria-current={pathname === own ? "page" : undefined}>
        {label}
      </Link>
    );
  return (
    <details name="site-menu" open={open}>
      <summary className="n-row" data-here={open || undefined}>
        {label} <ChevronDown aria-hidden />
      </summary>
      <ul>
        {items.map(({ href, name, text, feature }) => (
          <li key={name}>
            <Link href={href} aria-current={pathname === href ? "page" : undefined}>
              <span className="n-name">
                {name} {feature && <StatusBadge feature={feature} />}
              </span>
              <span className="n-text">{text}</span>
            </Link>
          </li>
        ))}
        {all && (
          <li>
            <Link href={all.href} aria-current={pathname === all.href ? "page" : undefined} className="n-all">
              {all.name} <ArrowRight aria-hidden />
            </Link>
          </li>
        )}
      </ul>
    </details>
  );
}

/** Phones and tablets: the menu fills the screen under the same bar, with log in and sign up always in reach. */
function MobileNav({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Turning a tablet to landscape brings the desktop bar back, so the menu steps aside
    const wide = window.matchMedia("(min-width: 64rem)");
    const close = () => wide.matches && setOpen(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  const here = menuFor(pathname);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="s-nav__menu min-[64rem]:hidden">
        <Menu className="size-5" aria-hidden />
      </button>
      <SheetContent side="top" showCloseButton={false} className="site n-sheet" data-lenis-prevent>
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <div className="s-nav n-sheet__bar">
          <div className="s-container">
            <div className="s-nav__pill">
              <Logo href="/" />
              <div className="s-nav__actions">
                <ThemeSwitch />
                <SheetClose className="s-nav__menu" aria-label="Close menu">
                  <X className="size-5" aria-hidden />
                </SheetClose>
              </div>
            </div>
          </div>
        </div>
        <nav aria-label="Main" className="n-sheet__links" onClick={(e) => (e.target as Element).closest("a") && setOpen(false)}>
          {MENUS.map((menu) => (
            <MobileGroup key={menu.label} menu={menu} open={menu.label === here} pathname={pathname} />
          ))}
        </nav>
        <div className="n-sheet__foot">
          <Link href="/login" onClick={() => setOpen(false)} className="s-btn s-btn--ghost">
            Log in
          </Link>
          <TrackedLink place="nav-menu" href="/signup" className="s-btn s-btn--primary">
            Get started free
          </TrackedLink>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Whether the bar is over one of the page's off-white bands (.d-day), where it takes their colours. */
function useOverDaylight(pathname: string) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const bands = [...document.querySelectorAll(".d-day")];
    if (!bands.length) return;
    const check = () => setOver(bands.some((el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return top <= 40 && bottom > 40; // the bar's middle
    }));
    check();
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      window.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
      setOver(false);
    };
  }, [pathname]);
  return over;
}

/**
 * The marketing navbar: a floating pill, the same on every page. The logo on the left, the four menus and
 * the pricing link of src/content/navigation.ts in the middle, log in and an orange free-account button on the right. An orange dot marks the
 * page you are on. `bar` stays 12px from the top of the window; `overlay` is the same bar without the stickiness, for
 * pages that place it over their own first section. Below 64rem the links move into a full-screen menu.
 */
export function SiteNav({ variant = "bar" }: { variant?: "overlay" | "bar" }) {
  const pathname = usePathname() ?? "/";
  const bar = useRef<HTMLElement>(null);
  const day = useOverDaylight(pathname);

  return (
    <header ref={bar} data-day={day || undefined} className={cn("s-nav z-30 font-display", variant === "overlay" ? "relative" : "sticky top-3")}>
      <div className="s-container">
        <div className="s-nav__pill">
          <Logo href="/" />
          <DesktopNav pathname={pathname} bar={bar} />
          <div className="s-nav__actions">
            <span className="max-sm:hidden">
              <ThemeSwitch />
            </span>
            <Link href="/login" className="s-nav__link max-sm:hidden">
              Log in
            </Link>
            <TrackedLink place="nav" href="/signup" className="s-btn s-btn--primary s-nav__cta">
              Get started free
            </TrackedLink>
            <MobileNav pathname={pathname} />
          </div>
        </div>
      </div>
    </header>
  );
}
