import type { Metadata } from "next";

import { WhatsNewScreen } from "@/features/releases/whats-new-screen";

export const metadata: Metadata = { title: "What's new" };

export default function WhatsNewPage() {
  return <WhatsNewScreen />;
}
