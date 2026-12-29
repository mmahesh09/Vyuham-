import type { Metadata } from "next";

import { StudioHome } from "@/features/ml-studio/studio-home";

export const metadata: Metadata = { title: "ML Studio" };

export default function MlStudioPage() {
  return <StudioHome />;
}
