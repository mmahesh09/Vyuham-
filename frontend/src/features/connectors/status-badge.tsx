import { Badge } from "@/components/reui/badge";

import { STATUS_LABEL, type ConnectorStatus } from "./status";

const VARIANT = { available: "success-light", beta: "warning-light", coming_soon: "outline", on_request: "outline" } as const;

export function ConnectorStatusBadge({ status }: { status: ConnectorStatus }) {
  return (
    <Badge variant={VARIANT[status]} className="shrink-0 whitespace-nowrap">
      {STATUS_LABEL[status]}
    </Badge>
  );
}
