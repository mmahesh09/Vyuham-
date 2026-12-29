import type { Metadata } from "next";
import { Suspense } from "react";

import { Explore } from "@/features/hub/explore";

export const metadata: Metadata = { title: "Explore the Hub" };

export default function ExplorePage() {
  return (
    <Suspense>
      <Explore />
    </Suspense>
  );
}
