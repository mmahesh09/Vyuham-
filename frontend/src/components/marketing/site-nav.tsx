"use client";

import {
  ArrowRight,
  BarChart3,
  BookA,
  BookOpen,
  BrainCircuit,
  ChevronDown,
  Download,
  LayoutGrid,
  LifeBuoy,
  Menu,
  MousePointerClick,
  Newspaper,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState, type ReactNode } from "react";

import { Logo } from "@/components/layout/logo";
import { ThemeSwitch } from "@/components/marketing/theme-switch";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { area } from "@/content/platform";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type NavLink = { href: string; label: string; match: (path: string) => boolean };
type MenuItem = { href: string; name: string; kind?: string; text: string; icon: LucideIcon };

/** The "Platform" menu: the three services, then the overview. Machine learning has no page of its own yet. */
export const PRODUCTS: MenuItem[] = [
  { href: area("analytics").href, name: "Data Analytics", text: area("analytics").summary, icon: BarChart3 },
  { href: area("data-engineering").href, name: "Data Engineering", text: area("data-engineering").summary, icon: Workflow },
  { href: "/#machine-learning", name: "Machine Learning", kind: "Rolling out", text: "Predict a column, with models tested on rows they never saw.", icon: BrainCircuit },
  { href: "/platform", name: "Platform overview", text: "How the services work together on your own data.", icon: LayoutGrid },
];
/** The "Resources" menu: the docs, the glossary, the blog, help and support, and the downloads. */
export const RESOURCES: MenuItem[] = [
  { href: "/docs", name: "Documentation", text: "Step-by-step guides from first upload to Gold tables and roles.", icon: BookOpen },
  { href: "/glossary", name: "Glossary", text: "Data engineering, analytics and machine learning terms in plain words.", icon: BookA },
  { href: "/blog", name: "Blog", text: "Guides to data engineering, analytics and AI, and product news.", icon: Newspaper },
  { href: "/support-center", name: "Help & support", text: "Help articles, system status and a way to reach the team.", icon: LifeBuoy },
  { href: "/downloads", name: "Downloads", text: "Vyuham for Windows and for your own server, coming soon.", icon: Download },
];
type SideLinks = { title: string; links: [label: string, href: string][] };
const PLATFORM_SIDE: SideLinks = { title: "Databases", links: [["PostgreSQL", "/integrations/postgresql"], ["MySQL and MariaDB", "/integrations/mysql"], ["SQL Server", "/integrations/sql-server"], ["All integrations", "/integrations"]] };
const RESOURCES_SIDE: SideLinks = { title: "More", links: [["Help center", "/help"], ["System status", "/status"], ["Integrations", "/integrations"], ["About Vyuham", "/about"]] };
const TRY = { href: "/try", label: "Try Vyuham with sample data" };
const productsActive = (p: string) => p.startsWith("/try") || p.startsWith("/product") || p.startsWith("/platform");
const resourcesActive = (p: string) =>
  ["/docs", "/glossary", "/blog", "/help", "/support-center", "/status", "/downloads"].some((r) => p.startsWith(r));

export const NAV: NavLink[] = [
  { href: "/", label: "Home", match: (p) => p === "/" },
  { href: "/pricing", label: "Pricing", match: (p) => p.startsWith("/pricing") },
  { href: "/about", label: "About", match: (p) => p.startsWith("/about") },
];

/** A desktop menu, laid out like modal.com's: the items two by two, then a ruled column of short links. */
function NavMenu({ label, items, active, side }: { label: string; items: MenuItem[]; active: boolean; side: SideLinks }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" data-active={active || undefined} className="s-nav__link group gap-1" />}>
        {label}
        <ChevronDown className="size-3.5 opacity-70 transition-transform duration-200 group-data-[popup-open]:rotate-180 motion-reduce:transition-none" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" sideOffset={18} className="s-menu w-[min(860px,94vw)] rounded-3xl p-7">
        <div className="s-menu__main">
          <p>{label}</p>
          {items.map(({ href, name, kind, text, icon: Icon }) => (
            <DropdownMenuItem key={name} render={<Link href={href} />} className="s-menu__item flex-col items-start gap-1 rounded-xl p-3">
              <span className="s-menu__name">
                <Icon aria-hidden /> {name} {kind && <small>{kind}</small>}
              </span>
              <span className="s-menu__text">{text}</span>
            </DropdownMenuItem>
          ))}
        </div>
        <div className="s-menu__side">
          <p>{side.title}</p>
          {side.links.map(([name, href]) => (
            <DropdownMenuItem key={name} render={<Link href={href} />} className="s-menu__link min-h-10 rounded-xl px-3 py-2">
              {name}
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A menu's items in the mobile sheet, boxed under the menu's name. */
function MobileGroup({ label, items, pathname, onNavigate, children }: { label: string; items: MenuItem[]; pathname: string; onNavigate: () => void; children?: ReactNode }) {
  return (
    <div className="my-1 flex flex-col gap-1 rounded-2xl border border-line p-1.5" role="group" aria-label={label}>
      <p className="px-3 pb-0.5 pt-1.5 text-[12px] font-medium text-faint">{label}</p>
      {items.map(({ href, name, kind, icon: Icon }) => {
        const active = pathname.startsWith(href);
        return (
          <Link
            key={name}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-12 items-center gap-3 rounded-full px-3 text-[15px] transition-colors",
              active ? "bg-surface-2 text-text" : "text-muted hover:bg-surface hover:text-text",
            )}
          >
            <Icon className="size-4 shrink-0 text-faint" aria-hidden />
            <span>
              <span className="font-medium text-text">{name}</span>
              {kind && <span className="text-[13px] text-faint"> ({kind})</span>}
            </span>
          </Link>
        );
      })}
      {children}
    </div>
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
 * The marketing navbar: a floating pill, the same on every page. The logo on the left, four links in the middle
 * (Platform ▾ (the three services and the overview) · Resources ▾ (Docs, Glossary, Blog, Help & support, Downloads) · Pricing · About), log in
 * and an orange free-account button on the right. `bar` stays 12px from the top of the window; `overlay` is the same
 * bar without the stickiness, for pages that place it over their own first section.
 * Below lg the links move into a slide-in sheet, where the products are listed under their own heading.
 */
export function SiteNav({ variant = "bar" }: { variant?: "overlay" | "bar" }) {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const day = useOverDaylight(pathname);
  const overlay = variant === "overlay";
  const link = (l: NavLink) => {
    const active = l.match(pathname);
    return (
      <Link
        key={l.href}
        href={l.href}
        aria-current={active ? "page" : undefined}
        className="s-nav__link"
      >
        {l.label}
      </Link>
    );
  };

  return (
    <header
      data-day={day || undefined}
      className={cn("s-nav z-30 font-display", overlay ? "relative" : "sticky top-3")}
    >
      <div className="s-container">
        <div className="s-nav__pill">
          <Logo href="/" />
          <nav aria-label="Main" className="s-nav__links max-lg:hidden">
            <NavMenu label="Platform" items={PRODUCTS} active={productsActive(pathname)} side={PLATFORM_SIDE} />
            <NavMenu label="Resources" items={RESOURCES} active={resourcesActive(pathname)} side={RESOURCES_SIDE} />
            {NAV.slice(1).map(link)}
          </nav>

          <div className="s-nav__actions">
            <ThemeSwitch />
            <Link href="/login" className="s-nav__link max-sm:hidden">
              Log in
            </Link>
            <TrackedLink
              place="nav"
              href="/signup"
              className="s-btn s-btn--primary s-nav__cta max-sm:hidden"
            >
              Start for free
            </TrackedLink>
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
              aria-expanded={open}
              className="s-nav__menu lg:hidden"
            >
              <Menu className="size-5" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-[min(320px,88vw)] gap-6 border-line bg-bg px-4 py-5 font-display">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="pr-10">
            <Logo href="/" />
          </div>
          <nav aria-label="Main" className="flex flex-col gap-1">
            {NAV.map((l, i) => {
              const active = l.match(pathname);
              return (
                <Fragment key={l.href}>
                  <Link
                    href={l.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 items-center rounded-full px-3 text-[16px] transition-colors",
                      active ? "bg-surface-2 font-medium text-text" : "text-muted hover:bg-surface hover:text-text",
                    )}
                  >
                    {l.label}
                  </Link>
                  {i === 0 && (
                    <MobileGroup label="Platform" items={PRODUCTS} pathname={pathname} onNavigate={() => setOpen(false)}>
                      <Link
                        href={TRY.href}
                        onClick={() => setOpen(false)}
                        aria-current={pathname.startsWith(TRY.href) ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center gap-3 rounded-full px-3 text-[14px] transition-colors",
                          pathname.startsWith(TRY.href) ? "bg-surface-2 text-text" : "text-muted hover:bg-surface hover:text-text",
                        )}
                      >
                        <MousePointerClick className="size-4 shrink-0 text-faint" aria-hidden />
                        {TRY.label}
                      </Link>
                    </MobileGroup>
                  )}
                  {i === 0 && <MobileGroup label="Resources" items={RESOURCES} pathname={pathname} onNavigate={() => setOpen(false)} />}
                </Fragment>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col gap-2 border-t border-line pt-5">
            <Link
              href="/login"
              onClick={() => setOpen(false)}
              className="btn-ghost flex min-h-12 items-center justify-center rounded-xl! text-[15px] text-text"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              onClick={() => setOpen(false)}
              className="btn-primary flex min-h-12 items-center justify-center gap-2 rounded-xl! text-[15px] font-medium"
            >
              Start for free <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}
