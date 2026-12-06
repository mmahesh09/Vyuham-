import { cn } from "@/lib/utils";

/**
 * Page width caps, measured against the space left of the sidebar (never the whole viewport).
 * - narrow: reading and single forms; long lines hurt here.
 * - medium: settings and threads with a side column.
 * - default: lists and overviews.
 * - wide: tables and canvases that should take every pixel, inside the normal page padding.
 * - bleed: workbenches (SQL, pipeline canvas) that own the whole area under the top bar.
 */
export const PAGE_WIDTHS = {
  narrow: "max-w-[880px]",
  medium: "max-w-[1180px]",
  default: "max-w-[1560px]",
  wide: "max-w-none",
  bleed: "max-w-none -mx-4 -my-5 sm:-mx-6 flex-1 gap-0",
} as const;

/** The one place page widths live. */
export function PageContainer({
  width = "default",
  className,
  ...props
}: React.ComponentProps<"div"> & { width?: keyof typeof PAGE_WIDTHS }) {
  return <div className={cn("mx-auto flex w-full min-w-0 flex-col gap-5", PAGE_WIDTHS[width], className)} {...props} />;
}
