"use client";

import { Menu, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useState } from "react";

import { usePageCrumb } from "@/components/app/page-crumb";
import { NAV_GROUPS, SidebarNav, WorkspaceBadge } from "@/components/layout/sidebar";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { NotificationBell } from "@/features/alerts/notification-bell";
import { FeedbackButton } from "@/features/support/feedback-dialog";
import { useUiStore } from "@/stores/ui-store";

const SECTIONS: Record<string, string> = {
  ...Object.fromEntries(NAV_GROUPS.flatMap((g) => g.items.map((i) => [i.href, i.label]))),
  "/data-engineering": "Data Engineering", // the sidebar says "Overview" under that heading
  "/profile": "Profile",
  "/start": "Get started",
};

/** Section › page, from the URL plus the name the page reports (a dashboard's title). */
function useCrumbs() {
  const pathname = usePathname();
  const crumb = usePageCrumb((s) => s.crumb);
  const first = `/${pathname.split("/")[1] ?? ""}`;
  if (SECTIONS[pathname]) return [{ label: SECTIONS[pathname] }];
  const section = SECTIONS[first];
  if (!section) return [];
  const deeper = pathname.split("/").filter(Boolean).length > 1;
  if (!deeper) return [{ label: section }];
  return [{ label: section, href: first }, { label: crumb ?? (pathname.endsWith("/new") ? "New" : "…") }];
}

/** Sticky top bar: where you are, search or ask (Ctrl/⌘ K), notifications, theme, and the menu on small screens. */
export function Topbar({ workspaceName, userName }: { workspaceName: string; userName: string }) {
  const openCommand = useUiStore((s) => s.openCommand);
  const crumbs = useCrumbs();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)), []);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-bg/90 px-3 backdrop-blur-md sm:px-6">
      <button
        type="button"
        onClick={() => setMenuOpen(true)}
        aria-label="Open menu"
        className="flex size-8 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-text lg:hidden"
      >
        <Menu className="size-4" aria-hidden />
      </button>

      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap gap-1.5 text-[13px] sm:gap-1.5">
          {crumbs.map((c, i) => (
            <Fragment key={i}>
              {i > 0 && <BreadcrumbSeparator className="text-line-strong" />}
              <BreadcrumbItem className="min-w-0">
                {c.href ? (
                  <Link href={c.href} className="truncate text-faint transition-colors hover:text-text">
                    {c.label}
                  </Link>
                ) : (
                  <BreadcrumbPage className="truncate font-medium text-text">{c.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>

      <button
        type="button"
        data-tour="search"
        onClick={() => openCommand()}
        aria-label="Search or ask a question"
        className="flex h-[34px] items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-faint transition-colors hover:border-line-strong hover:text-text max-sm:w-[34px] max-sm:justify-center max-sm:px-0 sm:w-[300px]"
      >
        <Search className="size-3.5 shrink-0" aria-hidden />
        <span className="flex-1 text-left max-sm:hidden">Search or ask…</span>
        <kbd className="rounded border border-line-strong px-1.5 font-mono text-[11px] leading-4 text-faint max-sm:hidden">{mac ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <div className="flex items-center gap-0.5">
        <FeedbackButton />
        <NotificationBell />
      </div>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="flex w-[264px] flex-col gap-4 bg-sidebar p-3">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <div className="pl-1.5 pt-1">
            <WorkspaceBadge workspaceName={workspaceName} onNavigate={() => setMenuOpen(false)} />
          </div>
          <SidebarNav workspaceName={workspaceName} userName={userName} onNavigate={() => setMenuOpen(false)} />
        </SheetContent>
      </Sheet>
    </header>
  );
}
