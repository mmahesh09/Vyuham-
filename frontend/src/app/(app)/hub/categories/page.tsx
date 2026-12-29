import type { Metadata } from "next";

import { Categories } from "@/features/hub/categories";

export const metadata: Metadata = { title: "Hub categories" };

export default function CategoriesPage() {
  return <Categories />;
}
