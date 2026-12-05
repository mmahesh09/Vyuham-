import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * The app's one surface: a raised, hairline-bordered box with 14px corners and a faint top highlight. `surface` pads its content; `list` holds
 * divided rows (put `PanelRow`s inside); `flush` has no padding (tables, editors, a PanelHeader on top);
 * `interactive` is a whole-panel link whose border darkens on hover. Never nest panels.
 */
export const panelVariants = cva("rounded-2xl border border-line bg-surface shadow-[inset_0_1px_0_rgb(255_255_255/0.035)]", {
  variants: {
    variant: {
      surface: "p-5",
      list: "flex flex-col divide-y divide-line overflow-hidden",
      flush: "flex flex-col overflow-hidden",
      interactive: "block p-5 transition-colors duration-100 hover:border-line-strong focus-visible:border-primary focus-visible:outline-none",
    },
  },
  defaultVariants: { variant: "surface" },
});

export function Panel({ variant, className, ...props }: React.ComponentProps<"div"> & VariantProps<typeof panelVariants>) {
  return <div className={cn(panelVariants({ variant }), className)} {...props} />;
}

/** Title bar of a `flush` or `list` panel: a 40px row with the title left and small actions right. */
export function PanelHeader({
  title,
  description,
  actions,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-12 items-center justify-between gap-3 border-b border-line px-5 py-2.5", className)}>
      <div className="flex min-w-0 items-baseline gap-2">
        <h2 className="truncate text-[14px] font-medium text-text">{title}</h2>
        {description && <span className="truncate text-[12px] text-faint">{description}</span>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </div>
  );
}

/** A row inside a `list` panel. Pass `interactive` when the row is (or wraps) a link. */
export function PanelRow({ interactive, className, ...props }: React.ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      className={cn("flex items-center gap-3 px-5 py-3", interactive && "transition-colors duration-100 hover:bg-surface-2", className)}
      {...props}
    />
  );
}
