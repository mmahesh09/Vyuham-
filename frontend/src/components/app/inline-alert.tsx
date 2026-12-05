import { CircleAlert, Info } from "lucide-react";

import { cn } from "@/lib/utils";

/** One box for errors and notices: says what happened and what to do, next to where it happened. */
export function InlineAlert({
  tone = "error",
  children,
  action,
  className,
}: {
  tone?: "error" | "info";
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  const Icon = tone === "error" ? CircleAlert : Info;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3 py-2.5 text-[13px]",
        tone === "error" ? "border-accent/30 bg-accent/[0.06] text-text" : "border-line bg-surface-2 text-muted",
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "error" ? "text-accent" : "text-faint")} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
