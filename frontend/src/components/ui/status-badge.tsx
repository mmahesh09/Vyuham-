import { Badge } from "@/components/reui/badge";
import { FEATURES, FEATURE_STATUS_LABEL, type FeatureId, type FeatureStatus } from "@/content/features";
import { cn } from "@/lib/utils";

const VARIANT = { available: "success-light", beta: "warning-light", testing: "warning-light", not_integrated: "secondary", coming_soon: "secondary", planned: "outline" } as const;

/** How far along something is. Give it a `feature` where there is one, so the status comes from src/content/features.ts. */
export function StatusBadge({ className, ...of }: { className?: string } & ({ feature: FeatureId } | { status: FeatureStatus })) {
  const status = "feature" in of ? FEATURES[of.feature].status : of.status;
  return (
    <Badge variant={VARIANT[status]} className={cn("h-[22px] rounded-md border-border px-2 font-(family-name:--font-text) text-xs leading-none tracking-normal", className)}>
      {FEATURE_STATUS_LABEL[status]}
    </Badge>
  );
}
