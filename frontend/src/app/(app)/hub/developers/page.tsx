import type { Metadata } from "next";

import { Developers } from "@/features/hub/developers";

export const metadata: Metadata = { title: "Hub developers" };

export default function Page() {
  return <Developers />;
}
