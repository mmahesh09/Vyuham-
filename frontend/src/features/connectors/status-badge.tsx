import { Badge } from "@/components/reui/badge";
import { StatusBadge } from "@/components/ui/status-badge";

import { STATUS_LABEL, type ConnectorStatus } from "./status";

/** A connector's status. "On request" is the connector store's own; the rest look the same as everywhere else. */
export function ConnectorStatusBadge({ status }: { status: ConnectorStatus }) {
  if (status !== "on_request") return <StatusBadge status={status} />;
  return (
    <Badge variant="outline" className="h-[22px] rounded-md px-2 text-xs leading-none">
      {STATUS_LABEL.on_request}
    </Badge>
  );
}
