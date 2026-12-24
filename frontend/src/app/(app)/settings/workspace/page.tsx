import type { Metadata } from "next";

import { WorkspaceSettingsScreen } from "@/features/workspaces/workspace-settings-screen";

export const metadata: Metadata = { title: "Workspace settings" };

export default function WorkspaceSettingsPage() {
  return <WorkspaceSettingsScreen />;
}
