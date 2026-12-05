import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";

/** An empty screen is an invitation to act: an icon, one title, one sentence, one action. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  /** Smaller padding, for empty states inside cards. */
  compact?: boolean;
  className?: string;
}) {
  return (
    <Empty className={cn("gap-3 rounded-lg border border-dashed border-line-strong", compact ? "py-6" : "py-12", className)}>
      <EmptyHeader className="gap-1.5">
        {icon && (
          <EmptyMedia variant="icon" className="mb-1 size-8 rounded-md border border-line bg-surface text-faint [&_svg:not([class*='size-'])]:size-4">
            {icon}
          </EmptyMedia>
        )}
        <EmptyTitle className="text-[14px] font-semibold text-text">{title}</EmptyTitle>
        {description && <EmptyDescription className="max-w-[46ch] text-[13px] text-muted">{description}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
