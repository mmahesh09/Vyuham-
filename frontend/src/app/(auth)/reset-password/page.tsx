import type { Metadata } from "next";

import { AuthHeading } from "@/features/auth/auth-heading";
import { ResetPasswordForm } from "@/features/auth/auth-form";

export const metadata: Metadata = { title: "Set a new password", robots: { index: false, follow: false } };

/** Better Auth redirects here with ?token=… (valid link) or ?error=INVALID_TOKEN. */
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return (
    <>
      <AuthHeading
        title="Set a new password"
        subtitle="This signs you out on every device. You’ll log in again with the new password."
      />
      <ResetPasswordForm token={token} initialError={error ? "This reset link is invalid or has expired. Request a new one." : undefined} />
    </>
  );
}
