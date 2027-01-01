"use client";

import {
  Activity,
  BellRing,
  Blocks,
  Cable,
  ChartNoAxesColumn,
  ChevronRight,
  Code2,
  Compass,
  CreditCard,
  Database,
  FileText,
  Gauge,
  House,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  LifeBuoy,
  ListChecks,
  LogOut,
  Moon,
  MoreHorizontal,
  Network,
  NotebookText,
  PanelLeftClose,
  PanelLeftOpen,
  Presentation,
  RefreshCcwDot,
  ScrollText,
  Settings,
  ShieldCheck,
  Sigma,
  Sparkles,
  Sun,
  UserRound,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { LogoMark } from "@/components/layout/logo";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLogout, useMe } from "@/features/auth/hooks";
import { StatusMenu } from "@/features/presence/status-menu";
import { TeamStatusPopover } from "@/features/profile/team-status-popover";
import { initials } from "@/features/profile/team-tree";
import { useTour } from "@/features/tour/guided-tour";
import { cn } from "@/lib/utils";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  external?: boolean;
  /** Shown only to roles with this permission (app/permissions.py); the API refuses the page to everyone else. */
  perm?: string;
};
type NavGroup = { label?: string; items: NavItem[]; /** Folded away under a disclosure ("More"). */ secondary?: boolean };

/**
 * Grouped by platform module (docs/plans/platform-roadmap-2026-12.md). Intelligence comes first: Vyuham is an AI data
 * intelligence platform, so asking and the AI's own record lead, with the data work underneath. A module appears here
 * once it has real screens: Lakehouse, Data Science, Machine Learning, Generative AI, AI Governance and AI Evaluation
 * join as they ship. Rarely used pages fold under More.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Intelligence",
    items: [
      { href: "/home", label: "Overview", icon: House },
      { href: "/ask", label: "Ask", icon: Sparkles },
      { href: "/ai-activity", label: "AI activity", icon: Activity },
      // The website can be newer than the API, which only grants this once it has the Hub.
      { href: "/hub", label: "Hub", icon: Blocks, perm: "hub.view" },
    ],
  },
  {
    label: "Data Engineering",
    items: [
      // Shown once the API has the job history, like the Hub above.
      { href: "/data-engineering", label: "Overview", icon: ChartNoAxesColumn, perm: "jobs.view" },
      { href: "/data", label: "Datasets", icon: Database },
      { href: "/connections", label: "Connections", icon: Cable },
      { href: "/pipelines", label: "Pipelines", icon: Workflow },
      { href: "/dynamic-tables", label: "Dynamic tables", icon: RefreshCcwDot },
      { href: "/sql", label: "SQL Workbench", icon: Code2, perm: "data.write" },
      { href: "/lineage", label: "Lineage", icon: Network },
      { href: "/jobs", label: "Jobs", icon: ListChecks, perm: "jobs.view" },
    ],
  },
  {
    label: "Analytics",
    items: [
      { href: "/dashboards", label: "Dashboards", icon: LayoutDashboard },
      { href: "/metrics", label: "Metrics", icon: Sigma },
      { href: "/alerts", label: "Alerts", icon: BellRing },
      { href: "/reports", label: "Reports", icon: FileText },
    ],
  },
  {
    label: "Machine learning",
    // Shown once the API has notebooks, like the Hub above.
    items: [{ href: "/ml-studio", label: "ML Studio", icon: NotebookText, perm: "notebooks.view" }],
  },
  {
    label: "Administration",
    items: [
      { href: "/governance", label: "Governance", icon: ShieldCheck, perm: "governance.view" },
      { href: "/team", label: "Team", icon: Users },
      { href: "/usage", label: "Workload & cost", icon: Gauge, perm: "usage.view" },
      { href: "/billing", label: "Billing", icon: CreditCard },
      { href: "/settings/workspace", label: "Workspace settings", icon: Settings, perm: "workspace.settings" },
    ],
  },
  {
    label: "More",
    secondary: true,
    items: [
      { href: "/templates", label: "Templates", icon: LayoutTemplate },
      { href: "/lab", label: "Dashboard Lab", icon: LayoutGrid },
      // The open-slide deck app (my-deck/): a separate static app, so a full page load, not <Link>.
      { href: "/decks", label: "Decks", icon: Presentation, external: true },
      { href: "/support", label: "Help & support", icon: LifeBuoy },
      { href: "/whats-new", label: "What's new", icon: ScrollText },
    ],
  },
];

/**
 * The groups this person may use: items behind a permission they lack are left out, and so are empty groups.
 * Until /me has loaded (`permissions` undefined) everything shows, so the sidebar never flickers empty.
 */
export function visibleGroups(permissions: string[] | undefined): NavGroup[] {
  if (!permissions) return NAV_GROUPS;
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !i.perm || permissions.includes(i.perm)) })).filter(
    (g) => g.items.length > 0,
  );
}

const COLLAPSE_KEY = "vyuham:sidebar-collapsed";
const MORE_KEY = "vyuham:sidebar-more";

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function NavLink({ item, active, collapsed, onNavigate }: { item: NavItem; active: boolean; collapsed: boolean; onNavigate?: () => void }) {
  const { href, label, icon: Icon, external } = item;
  const className = cn(
    "group relative flex h-[30px] items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors duration-100",
    collapsed && "justify-center px-0",
    active ? "bg-sidebar-accent text-text" : "text-muted hover:bg-sidebar-accent/70 hover:text-text",
  );
  const content = (
    <>
      <Icon className={cn("size-4 shrink-0", active ? "text-primary" : "text-faint group-hover:text-muted")} strokeWidth={1.75} aria-hidden />
      {collapsed ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
    </>
  );
  return (
    <li>
      {external ? (
        <a href={href} data-tour={`nav-${href}`} className={className} title={collapsed ? label : undefined}>
          {content}
        </a>
      ) : (
        <Link
          href={href}
          data-tour={`nav-${href}`}
          aria-current={active ? "page" : undefined}
          className={className}
          title={collapsed ? label : undefined}
          onClick={onNavigate}
        >
          {content}
        </Link>
      )}
    </li>
  );
}

/** Links and the account row. Used by the desktop sidebar and the mobile drawer. */
export function SidebarNav({
  workspaceName,
  userName,
  collapsed = false,
  onNavigate,
}: {
  workspaceName: string;
  userName: string;
  collapsed?: boolean;
  /** Called after a link is followed (the mobile drawer closes itself). */
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const logout = useLogout();
  const startTour = useTour((s) => s.start);
  const { resolvedTheme, setTheme } = useTheme();
  const light = resolvedTheme === "light";
  const touring = useTour((s) => s.open);
  const groups = visibleGroups(useMe().data?.permissions);

  // "More" stays open when you're on one of its pages, during the tour, or when you left it open.
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    try {
      setMoreOpen(localStorage.getItem(MORE_KEY) === "1");
    } catch {
      /* storage blocked: start folded */
    }
  }, []);
  const toggleMore = () =>
    setMoreOpen((o) => {
      try {
        localStorage.setItem(MORE_KEY, o ? "0" : "1");
      } catch {
        /* not remembered */
      }
      return !o;
    });

  return (
    <>
      <div className="-mx-1 flex flex-1 flex-col gap-4 overflow-y-auto px-1 py-1">
        {groups.map((group, gi) => {
          const hasActive = group.items.some((i) => isActive(pathname, i.href));
          const open = !group.secondary || collapsed || moreOpen || hasActive || touring;
          return (
            <div key={gi} className="flex flex-col gap-px">
              {group.label && !collapsed && (
                group.secondary ? (
                  <button
                    type="button"
                    onClick={toggleMore}
                    aria-expanded={open}
                    className="flex h-6 items-center gap-1 rounded px-2.5 text-left text-[11.5px] font-medium text-faint transition-colors hover:text-muted"
                  >
                    {group.label}
                    <ChevronRight className={cn("size-3 transition-transform duration-100", open && "rotate-90")} aria-hidden />
                  </button>
                ) : (
                  <p className="flex h-6 items-center px-2.5 text-[11.5px] font-medium text-faint">{group.label}</p>
                )
              )}
              {group.label && collapsed && gi > 0 && <div className="mx-2 my-1 border-t border-sidebar-border" aria-hidden />}
              {open && (
                <ul className="flex flex-col gap-px">
                  {group.items.map((item) => (
                    <NavLink key={item.href} item={item} active={isActive(pathname, item.href)} collapsed={collapsed} onNavigate={onNavigate} />
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div data-tour="workspace" className={cn("flex items-center gap-2 border-t border-sidebar-border pt-3", collapsed && "flex-col")}>
        <StatusMenu initials={initials(userName)} />
        {!collapsed && (
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <span className="truncate text-[13px] font-medium text-text">{userName}</span>
            <TeamStatusPopover className="truncate text-left text-[12px] text-faint hover:text-text" />
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label="Account and workspace menu"
                className="flex size-7 shrink-0 items-center justify-center rounded-md text-faint transition-colors hover:bg-sidebar-accent hover:text-text"
              />
            }
          >
            <MoreHorizontal className="size-4" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side={collapsed ? "right" : "top"} align="end" className="w-56">
            <div className="px-2 py-1.5">
              <p className="truncate text-[13px] font-medium text-text">{userName}</p>
              <p className="truncate text-[12px] text-faint">{workspaceName} · Free beta</p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem render={<Link href="/profile" onClick={onNavigate} />}>
              <UserRound aria-hidden /> Profile
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => (onNavigate?.(), startTour())}>
              <Compass aria-hidden /> Take the tour
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTheme(light ? "dark" : "light")}>
              {light ? <Moon aria-hidden /> : <Sun aria-hidden />} {light ? "Dark mode" : "Light mode"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => logout.mutate()} disabled={logout.isPending}>
              <LogOut aria-hidden /> Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}

/** The mark (links to the overview) and the workspace switcher, at the top of the sidebar and the mobile drawer. */
export function WorkspaceBadge({ workspaceName, collapsed = false, onNavigate }: { workspaceName: string; collapsed?: boolean; onNavigate?: () => void }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Link href="/home" aria-label={`${workspaceName}, overview`} className="shrink-0 rounded-md">
        <LogoMark className="size-6" />
      </Link>
      {!collapsed && <WorkspaceSwitcher workspaceName={workspaceName} onNavigate={onNavigate} />}
    </div>
  );
}

/** Desktop sidebar (lg and up): sticky, grouped, collapsible to an icon rail that's remembered per browser. */
export function Sidebar({ workspaceName, userName }: { workspaceName: string; userName: string }) {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "1");
    } catch {
      /* storage blocked: start expanded */
    }
  }, []);
  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* not remembered */
      }
      return !c;
    });
  };

  return (
    <nav
      aria-label="Main"
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col gap-4 border-r border-sidebar-border bg-sidebar px-2.5 pb-3 pt-3 lg:flex",
        collapsed ? "w-[56px]" : "w-[212px]",
      )}
    >
      <div className={cn("flex h-7 items-center gap-2", collapsed ? "flex-col justify-center" : "justify-between pl-1.5")}>
        <WorkspaceBadge workspaceName={workspaceName} collapsed={collapsed} />
        {!collapsed && (
          <button
            type="button"
            onClick={toggle}
            aria-label="Collapse sidebar"
            aria-expanded
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-faint transition-colors hover:bg-sidebar-accent hover:text-text"
          >
            <PanelLeftClose className="size-4" aria-hidden />
          </button>
        )}
      </div>
      {collapsed && (
        <button
          type="button"
          onClick={toggle}
          aria-label="Expand sidebar"
          aria-expanded={false}
          className="mx-auto flex size-8 items-center justify-center rounded-md text-faint transition-colors hover:bg-sidebar-accent hover:text-text"
        >
          <PanelLeftOpen className="size-4" aria-hidden />
        </button>
      )}
      <SidebarNav workspaceName={workspaceName} userName={userName} collapsed={collapsed} />
    </nav>
  );
}
