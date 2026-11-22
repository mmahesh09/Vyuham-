import type { Metadata } from "next";

import { Mark } from "@/components/ui/mark";
import { AuthHeading } from "@/features/auth/auth-heading";
import { TwoFactorForm } from "@/features/auth/two-factor-form";

export const metadata: Metadata = { title: "Two-factor check", robots: { index: false, follow: false } };

export default function TwoFactorPage() {
  return (
    <>
      <AuthHeading
        title="One more step"
        subtitle={
          <>
            Enter the code from your <Mark sweepOnLoad>authenticator app</Mark> to finish logging in.
          </>
        }
      />
      <TwoFactorForm />
    </>
  );
}
