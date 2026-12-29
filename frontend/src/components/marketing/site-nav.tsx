"use client";

import { NavigationMenu } from "@base-ui/react/navigation-menu";
import type { BaseUIEvent } from "@base-ui/react/types";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject } from "react";

import { Logo } from "@/components/layout/logo";
import { NavFigure } from "@/components/marketing/nav-figure";
import { ThemeSwitch } from "@/components/marketing/theme-switch";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { MENUS, menuFor, type NavGroup, type NavItem, type NavMenu } from "@/content/navigation";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import "./site-nav.css";

/** A page in a menu. One without an address isn't built yet, so it is named and marked but can't be followed. */
function MenuCard({ item: { name, text, href, note, figure } }: { item: NavItem }) {
  const body = (
    <>
      {figure && <NavFigure kind={figure} />}
      <span className="n-name">
        {name} {note && <small>{note}</small>}
        {!href && <small className="n-soon">Coming soon</small>}
      </span>
      <span className="n-text">{text}</span>
    </>
  );
  if (!href) return <span className="n-card">{body}</span>;
  return (
    <NavigationMenu.Link closeOnClick render={<Link href={href} />} className="n-card">
      {body}
    </NavigationMenu.Link>
  );
}

/** Half of the Ecosystem menu: the destination by name, six ways into it, and all of it. */
function GroupPanel({ group: { name, text, href, note, items, all } }: { group: NavGroup }) {
  const link = (to: string, className: string, body: ReactNode) => (
    <NavigationMenu.Link closeOnClick render={<Link href={to} />} className={className}>
      {body}
    </NavigationMenu.Link>
  );
  return (
    <section aria-label={name} className="n-group">
      {link(
        href,
        "n-group__head",
        <>
          <span className="n-group__name">
            {name} {note && <small>{note}</small>}
          </span>
          <span className="n-text">{text}</span>
        </>,
      )}
      <ul>
        {items.map((item) => (
          <li key={item.name}>{link(item.href!, "n-line", item.name)}</li>
        ))}
      </ul>
      {link(
        all.href,
        "n-all",
        <>
          {all.name} <ArrowRight aria-hidden />
        </>,
      )}
    </section>
  );
}

/** What a menu opens to: two destinations side by side, a row of cards, or one drawing beside a list. */
function MenuPanel({ menu: { items = [], groups, intro } }: { menu: NavMenu }) {
  if (groups)
    return (
      <div className="n-panel" data-kind="groups">
        {groups.map((group) => (
          <GroupPanel key={group.name} group={group} />
        ))}
      </div>
    );
  return (
    <div className="n-panel" data-kind={intro ? "list" : "cards"}>
      {intro && (
        <div className="n-intro">
          <NavFigure kind={intro.figure} />
          <p>{intro.text}</p>
        </div>
      )}
      <ul style={intro ? undefined : { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item) => (
          <li key={item.name}>
            <MenuCard item={item} />
          </li>
        ))}
      </ul>
    </div>
  );
}

const REST = 80, CLOSE = 400, SETTLE = 500;

/**
 * Menus that open on hover without closing on the way to a card. The library switches the moment the pointer touches
 * another name, so its own hover is off: here the pointer has to rest on a name, which then counts as a click on it.
 */
function useHoverIntent() {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const openedAt = useRef(0);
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
  const leave = (e: PointerEvent) => e.pointerType === "mouse" && later(CLOSE, () => setOpen(null));
  const own = (e: BaseUIEvent<MouseEvent>) => e.preventBaseUIHandler();

  return {
    open,
    root,
    change: (next: string | null, { reason }: NavigationMenu.Root.ChangeEventDetails) => {
      // Pressing a name just as its menu opens under the pointer means "open", not "close again"
      if (next === null && reason === "trigger-press" && Date.now() - openedAt.current < SETTLE) return;
      window.clearTimeout(timer.current);
      setOpen(next);
    },
    trigger: (name: string) => ({
      onMouseEnter: own,
      onMouseMove: own,
      onMouseLeave: own,
      onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
        if (e.pointerType !== "mouse") return;
        const el = e.currentTarget;
        if (open === name) return window.clearTimeout(timer.current);
        later(REST, () => {
          openedAt.current = Date.now();
          el.click();
        });
      },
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
        {MENUS.map((menu) => (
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

function MobileLinks({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return (
    <ul>
      {items.map(({ href, name, note, text }) => {
        const body = (
          <>
            <b>{name}</b> {note && <small>{note}</small>}
            {!href && <small className="n-soon">Coming soon</small>}
            {text && <span className="n-text">{text}</span>}
          </>
        );
        return (
          <li key={name}>
            {href ? (
              <Link href={href} aria-current={pathname === href ? "page" : undefined}>
                {body}
              </Link>
            ) : (
              <span>{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** One menu on phones and tablets: a large row that opens to its pages. Opening one closes the last. */
function MobileGroup({ menu: { label, items, groups }, open, pathname }: { menu: NavMenu; open: boolean; pathname: string }) {
  return (
    <details name="site-menu" open={open}>
      <summary className="n-row" data-here={open || undefined}>
        {label} <ChevronDown aria-hidden />
      </summary>
      {items && <MobileLinks items={items} pathname={pathname} />}
      {groups?.map((group) => (
        <section key={group.name} aria-label={group.name}>
          <h3>
            {group.name} {group.note && <small>{group.note}</small>}
          </h3>
          <MobileLinks items={[group.all, ...group.items]} pathname={pathname} />
        </section>
      ))}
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
            Start for free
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
 * The marketing navbar: a floating pill, the same on every page. The logo on the left, the five menus of
 * src/content/navigation.ts in the middle, log in and an orange free-account button on the right. An orange dot marks the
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
              Start for free
            </TrackedLink>
            <MobileNav pathname={pathname} />
          </div>
        </div>
      </div>
    </header>
  );
}
