"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { usePageCrumb } from "@/components/app/page-crumb";
import { cn } from "@/lib/utils";

type Props = {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Detail pages: a link back to the list. */
  back?: { href: string; label: string };
  /** Buttons on the right of the title. */
  actions?: React.ReactNode;
  /** Small facts next to the title (counts, status, owner). */
  meta?: React.ReactNode;
  /** The page's name in the top bar breadcrumb, for pages whose title isn't plain text or is data (a dashboard's name). */
  crumb?: string;
  className?: string;
  /** Tabs or a toolbar that belong to the header. */
  children?: React.ReactNode;
};

/** Every app page starts with this: a compact title, one line of context, actions on the right. */
export function PageHeader({ title, description, back, actions, meta, crumb, className, children }: Props) {
  const setCrumb = usePageCrumb((s) => s.setCrumb);
  useEffect(() => {
    if (!crumb) return;
    setCrumb(crumb);
    return () => setCrumb(null);
  }, [crumb, setCrumb]);

  return (
    <header className={cn("flex flex-col gap-3", className)}>
      {back && (
        <Link href={back.href} className="-ml-0.5 flex w-fit items-center gap-0.5 rounded text-[12.5px] text-faint transition-colors hover:text-text">
          <ChevronLeft className="size-3.5" aria-hidden />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            {typeof title === "string" ? <h1 className="type-page-title truncate text-text">{title}</h1> : title}
            {meta && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-faint">{meta}</div>}
          </div>
          {description && <div className="max-w-[80ch] text-[13px] leading-relaxed text-muted">{description}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
