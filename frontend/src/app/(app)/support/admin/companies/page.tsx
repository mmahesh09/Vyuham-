import type { Metadata } from "next";

import { AdminCompanies } from "@/features/support/admin-companies";

export const metadata: Metadata = { title: "Trusted companies" };

export default function TrustedCompaniesPage() {
  return <AdminCompanies />;
}
