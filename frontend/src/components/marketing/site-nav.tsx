"use client";

import { ArrowRight, BarChart3, ChevronDown, Menu, MousePointerClick, Workflow, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";

import { Logo } from "@/components/layout/logo";
import { TrackedLink } from "@/components/marketing/tracked-link";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type NavLink = { href: string; label: string; match: (path: string) => boolean };
type Product = { href: string; name: string; kind: string; text: string; icon: LucideIcon };

/** The two products in the "Products" menu: Vyuham for analytics, Kaveri for data engineering. */
export const PRODUCTS: Product[] = [
  {
    href: "/product/analytics",
    name: "Vyuham",
    kind: "Analytics",
    text: "Ask in plain English, dashboards, metrics, alerts and share links.",
    icon: BarChart3,
  },
  {
    href: "/product/data-engineering",
    name: "Kaveri",
    kind: "Engineering platform",
    text: "Pipelines, the AI Data Engineer, SQL Workbench, dynamic tables and governance.",
    icon: Workflow,
  },
];
const TRY = { href: "/try", label: "Try Vyuham with sample data" };
const productsActive = (p: string) => p.startsWith("/try");

export const NAV: NavLink[] = [
  { href: "/", label: "Home", match: (p) => p === "/" },
  { href: "/pricing", label: "Pricing", match: (p) => p.startsWith("/pricing") },
  { href: "/about", label: "About", match: (p) => p.startsWith("/about") },
  { href: "/blog", label: "Blog", match: (p) => p.startsWith("/blog") },
  {
    href: "/support-center",
    label: "Support",
    match: (p) => p.startsWith("/support-center") || p.startsWith("/help") || p.startsWith("/status"),
  },
];

/** Desktop "Products" button and menu: Vyuham, Kaveri, and the sample-data demo. */
function ProductsMenu({ active }: { active: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className={cn(
              "s-nav__link group gap-1",
              active && "text-text",
            )}
          />
        }
      >
        Product
        <ChevronDown className="size-3.5 opacity-70 transition-transform duration-200 group-data-[popup-open]:rotate-180 motion-reduce:transition-none" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" sideOffset={14} className="w-[min(360px,90vw)] rounded-xl p-1.5">
        {PRODUCTS.map(({ href, name, kind, text, icon: Icon }) => (
          <DropdownMenuItem key={name} render={<Link href={href} />} className="items-start gap-3 rounded-md p-3">
            <Icon className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[14px] font-medium text-text">
                {name}
              </span>
              <span className="text-[13px] text-faint">{kind}</span>
              <span className="text-[13px] leading-snug text-muted">{text}</span>
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem render={<Link href={TRY.href} />} className="gap-3 rounded-md px-3 py-2.5 text-[12.5px] text-muted">
          <MousePointerClick className="size-4 text-faint" aria-hidden />
          {TRY.label}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The marketing navbar: a floating glass pill with the logo, the links centred (Product (Vyuham, Kaveri) ·
 * Pricing · About · Blog · Support), then log in and the free-account action. `bar` keeps the pill stuck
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
      className={cn("s-nav z-30", overlay ? "relative" : "sticky top-0")}
    >
      <div className="s-container">
        <div className="s-nav__pill">
          <Logo href="/" />
          <nav aria-label="Main" className="s-nav__links max-lg:hidden">
            <ProductsMenu active={productsActive(pathname)} />
            {NAV.slice(1).map(link)}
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
        <SheetContent side="right" className="w-[min(320px,88vw)] gap-6 border-line bg-bg px-4 py-5">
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
                      "flex min-h-12 items-center rounded-md px-3 text-[16px] transition-colors",
                      active ? "bg-surface-2 font-medium text-text" : "text-muted hover:bg-surface hover:text-text",
                    )}
                  >
                    {l.label}
                  </Link>
                  {i === 0 && (
                    <div className="my-1 flex flex-col gap-1 rounded-md border border-line p-1.5" role="group" aria-label="Products">
                      <p className="px-3 pb-0.5 pt-1.5 text-[12px] font-medium text-faint">Product</p>
                      {PRODUCTS.map(({ href, name, kind, icon: Icon }) => (
                        <Link
                          key={name}
                          href={href}
                          onClick={() => setOpen(false)}
                          className="flex min-h-12 items-center gap-3 rounded-lg px-3 text-[15px] text-muted transition-colors hover:bg-surface hover:text-text"
                        >
                          <Icon className="size-4 shrink-0 text-faint" aria-hidden />
                          <span>
                            <span className="font-medium text-text">{name}</span>{" "}<span className="text-[13px] text-faint">({kind})</span>
                          </span>
                        </Link>
                      ))}
                      <Link
                        href={TRY.href}
                        onClick={() => setOpen(false)}
                        aria-current={productsActive(pathname) ? "page" : undefined}
                        className={cn(
                          "flex min-h-11 items-center gap-3 rounded-lg px-3 text-[14px] transition-colors",
                          productsActive(pathname) ? "bg-surface-2 text-text" : "text-muted hover:bg-surface hover:text-text",
                        )}
                      >
                        <MousePointerClick className="size-4 shrink-0 text-faint" aria-hidden />
                        {TRY.label}
                      </Link>
                    </div>
                  )}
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
