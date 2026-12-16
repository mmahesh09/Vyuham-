"use client";

import {
  Activity,
  ArrowRight,
  BarChart3,
  BookOpen,
  CalendarClock,
  ChevronDown,
  LayoutGrid,
  LifeBuoy,
  Menu,
  MessageSquareText,
  MousePointerClick,
  Newspaper,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState, type ReactNode } from "react";

import { Logo } from "@/components/layout/logo";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { AREAS, type AreaSlug } from "@/content/platform";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type NavLink = { href: string; label: string; match: (path: string) => boolean };
type MenuItem = { href: string; name: string; kind?: string; text: string; icon: LucideIcon };

const AREA_ICONS: Record<AreaSlug, LucideIcon> = {
  "data-engineering": Workflow,
  analytics: BarChart3,
  "ai-ml": MessageSquareText,
  automation: CalendarClock,
  operations: Activity,
  governance: ShieldCheck,
};
/** The "Platform" menu: the overview, then the six areas from src/content/platform.ts. */
export const PRODUCTS: MenuItem[] = [
  { href: "/platform", name: "Platform overview", text: "How the six areas work together on your own data.", icon: LayoutGrid },
  ...AREAS.map((a) => ({ href: a.href, name: a.name, text: a.summary, icon: AREA_ICONS[a.slug] })),
];
/** The "Resources" menu: the product docs, the blog and the help center. */
export const RESOURCES: MenuItem[] = [
  { href: "/docs", name: "Documentation", text: "Step-by-step guides from first upload to Gold tables and roles.", icon: BookOpen },
  { href: "/blog", name: "Blog", text: "Guides to data engineering, analytics and AI, and product news.", icon: Newspaper },
  { href: "/help", name: "Help center", text: "Short answers to common questions.", icon: LifeBuoy },
];
const TRY = { href: "/try", label: "Try Vyuham with sample data" };
const productsActive = (p: string) => p.startsWith("/try") || p.startsWith("/product") || p.startsWith("/platform");
const resourcesActive = (p: string) => p.startsWith("/docs") || p.startsWith("/blog");

export const NAV: NavLink[] = [
  { href: "/", label: "Home", match: (p) => p === "/" },
  { href: "/pricing", label: "Pricing", match: (p) => p.startsWith("/pricing") },
  { href: "/downloads", label: "Downloads", match: (p) => p.startsWith("/downloads") },
  { href: "/about", label: "About", match: (p) => p.startsWith("/about") },
  {
    href: "/support-center",
    label: "Support",
    match: (p) => p.startsWith("/support-center") || p.startsWith("/help") || p.startsWith("/status"),
  },
];

/** A desktop menu button (Product, Resources): a card per item, and an optional last link under a rule. */
function NavMenu({ label, items, active, extra }: { label: string; items: MenuItem[]; active: boolean; extra?: typeof TRY }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<button type="button" data-active={active || undefined} className="s-nav__link group gap-1" />}
      >
        {label}
        <ChevronDown className="size-3.5 opacity-70 transition-transform duration-200 group-data-[popup-open]:rotate-180 motion-reduce:transition-none" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" sideOffset={14} className="w-[min(360px,90vw)] rounded-xl p-1.5 font-display">
        {items.map(({ href, name, kind, text, icon: Icon }) => (
          <DropdownMenuItem key={name} render={<Link href={href} />} className="items-start gap-3 rounded-md p-3">
            <Icon className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[14px] font-medium text-text">{name}</span>
              {kind && <span className="text-[13px] text-faint">{kind}</span>}
              <span className="text-[13px] leading-snug text-muted">{text}</span>
            </span>
          </DropdownMenuItem>
        ))}
        {extra && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href={extra.href} />} className="gap-3 rounded-md px-3 py-2.5 text-[12.5px] text-muted">
              <MousePointerClick className="size-4 text-faint" aria-hidden />
              {extra.label}
            </DropdownMenuItem>
          </>
        )}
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

/**
 * The marketing navbar: a floating glass pill with the logo, the links centred (Platform (overview and six areas) ·
 * Pricing · About · Resources (Docs, Blog, Help) · Support), then log in and the free-account action. `bar` keeps the pill stuck
 * 12px below the top of the window; `overlay` is the same pill without the stickiness, for pages that place
 * it over their own first section. Once the page scrolls the pill turns more solid and gains a shadow.
 * Below lg the links move into a slide-in sheet, where the products are listed under their own heading.
 */
export function SiteNav({ variant = "bar" }: { variant?: "overlay" | "bar" }) {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const overlay = variant === "overlay";
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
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
      data-scrolled={scrolled || undefined}
      className={cn("s-nav z-30 font-display", overlay ? "relative" : "sticky top-0")}
    >
      <div className="s-container">
        <div className="s-nav__pill">
          <Logo href="/" />
          <nav aria-label="Main" className="s-nav__links max-lg:hidden">
            <NavMenu label="Platform" items={PRODUCTS} active={productsActive(pathname)} extra={TRY} />
            {NAV.slice(1, 3).map(link)}
            <NavMenu label="Resources" items={RESOURCES} active={resourcesActive(pathname)} />
            {NAV.slice(3).map(link)}
          </nav>

          <div className="flex items-center gap-1">
            <Link href="/login" className="s-nav__link max-sm:hidden">
              Log in
            </Link>
            <TrackedLink
              place="nav"
              href="/signup"
              className="s-btn s-btn--primary s-btn--s s-nav__cta max-sm:hidden"
            >
              Start for free <ArrowRight className="size-3.5" aria-hidden />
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
                  {i === 2 && <MobileGroup label="Resources" items={RESOURCES} pathname={pathname} onNavigate={() => setOpen(false)} />}
                </Fragment>
              );
            })}
          </nav>
          <div className="mt-auto flex flex-col gap-2 border-t border-line pt-5">
            <Link
              href="/login"
              onClick={() => setOpen(false)}
              className="btn-ghost flex min-h-12 items-center justify-center rounded-full text-[15px] text-text"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              onClick={() => setOpen(false)}
              className="btn-primary flex min-h-12 items-center justify-center gap-2 rounded-full text-[15px] font-medium"
            >
              Start for free <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </SheetContent>
      </Sheet>
    </header>
  );
}
