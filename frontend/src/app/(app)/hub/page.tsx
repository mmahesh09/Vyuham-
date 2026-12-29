import type { Metadata } from "next";

import { HubHome } from "@/features/hub/hub-home";

export const metadata: Metadata = { title: "Hub" };

export default function HubHomePage() {
  return <HubHome />;
}
