import type { Metadata } from "next";

import { AuthHeading } from "@/features/auth/auth-heading";
import { ForgotPasswordForm } from "@/features/auth/auth-form";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false, follow: false } };

export default function ForgotPasswordPage() {
  return (
    <>
      <AuthHeading
        title="Forgot your password?"
        subtitle="Enter the email you signed up with and we’ll send you a reset link. Your data and dashboards stay as they are."
      />
      <ForgotPasswordForm />
    </>
  );
}
