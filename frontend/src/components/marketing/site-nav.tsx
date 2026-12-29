"use client";

import { NavigationMenu } from "@base-ui/react/navigation-menu";
import { ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";

import { Logo } from "@/components/layout/logo";
import { NavFigure } from "@/components/marketing/nav-figure";
import { ThemeSwitch } from "@/components/marketing/theme-switch";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { LINKS, MENUS, menuFor, type NavItem, type NavMenu } from "@/content/navigation";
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

/** What a menu opens to: pages drawn in dots with the plain ones in a ruled column, or one drawing beside the list. */
function MenuPanel({ menu: { items, intro } }: { menu: NavMenu }) {
  const drawn = items.filter((i) => i.figure);
  const plain = items.filter((i) => !i.figure);
  return (
    <div className="n-panel" data-kind={intro ? "list" : plain.length ? "split" : "drawn"}>
      {intro && (
        <div className="n-intro">
          <NavFigure kind={intro.figure} />
          <p>{intro.text}</p>
        </div>
      )}
      {[drawn, plain].map(
        (list, i) =>
          list.length > 0 && (
            <ul key={i} className={i ? "n-plain" : "n-drawn"}>
              {list.map((item) => (
                <li key={item.name}>
                  <MenuCard item={item} />
                </li>
              ))}
            </ul>
          ),
      )}
    </div>
  );
}

/** The links in the bar. The menus share one panel, as wide as the bar, which resizes as you move between them. */
function DesktopNav({ pathname, bar }: { pathname: string; bar: RefObject<HTMLElement | null> }) {
  const here = menuFor(pathname);
  return (
    <NavigationMenu.Root aria-label="Main" className="s-nav__links max-[72rem]:hidden">
      <NavigationMenu.List className="flex items-center">
        {MENUS.map((menu) => (
          <NavigationMenu.Item key={menu.label} value={menu.label}>
            <NavigationMenu.Trigger className="s-nav__link gap-1" data-here={menu.label === here || undefined}>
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
        {LINKS.map(({ label, href }) => (
          <NavigationMenu.Item key={href}>
            <NavigationMenu.Link render={<Link href={href} />} aria-current={pathname === href ? "page" : undefined} data-here={pathname.startsWith(href) || undefined} className="s-nav__link">
              {label}
            </NavigationMenu.Link>
          </NavigationMenu.Item>
        ))}
      </NavigationMenu.List>
      <NavigationMenu.Portal>
        <NavigationMenu.Positioner anchor={bar} sideOffset={8} collisionPadding={0} className="n-positioner">
          <NavigationMenu.Popup className="site n-popup">
            <NavigationMenu.Viewport className="n-viewport" />
          </NavigationMenu.Popup>
        </NavigationMenu.Positioner>
      </NavigationMenu.Portal>
    </NavigationMenu.Root>
  );
}

/** One menu on phones and tablets: a large row that opens to its pages. Opening one closes the last. */
function MobileGroup({ menu: { label, items }, open, pathname }: { menu: NavMenu; open: boolean; pathname: string }) {
  return (
    <details name="site-menu" open={open}>
      <summary className="n-row" data-here={open || undefined}>
        {label} <ChevronDown aria-hidden />
      </summary>
      <ul>
        {items.map(({ href, name, note, text }) => {
          const body = (
            <>
              <b>{name}</b> {note && <small>{note}</small>}
              {!href && <small className="n-soon">Coming soon</small>}
              <span className="n-text">{text}</span>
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
    </details>
  );
}

/** Phones and tablets: the menu fills the screen under the same bar, with log in and sign up always in reach. */
function MobileNav({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    // Turning a tablet to landscape brings the desktop bar back, so the menu steps aside
    const wide = window.matchMedia("(min-width: 72rem)");
    const close = () => wide.matches && setOpen(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  const here = menuFor(pathname);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="s-nav__menu min-[72rem]:hidden">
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
          {LINKS.map(({ label, href }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className="n-row">
              {label}
            </Link>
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
 * src/content/navigation.ts and its plain links in the middle, log in and an orange free-account button on the right. An orange dot marks the
 * page you are on. `bar` stays 12px from the top of the window; `overlay` is the same bar without the stickiness, for
 * pages that place it over their own first section. Below 72rem the links move into a full-screen menu.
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
