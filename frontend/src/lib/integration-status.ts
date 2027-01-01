import { mergeStatuses } from "@/features/integrations/grid";
import { publicGet } from "@/lib/public-api";

/** What the integration grid and the directory show: the API's statuses, read once an hour, or the built ones when it can't be reached. */
export const integrationStatuses = async () => mergeStatuses(await publicGet<Record<string, string>>("/connectors/status", 3600));
