import type { Metadata } from "next";

import { AuthHeading } from "@/features/auth/auth-heading";
import { TwoFactorForm } from "@/features/auth/two-factor-form";

export const metadata: Metadata = { title: "Two-factor check", robots: { index: false, follow: false } };

export default function TwoFactorPage() {
  return (
    <>
      <AuthHeading
        title="One more step"
        subtitle="Enter the code from your authenticator app to finish logging in."
      />
      <TwoFactorForm />
    </>
  );
}
