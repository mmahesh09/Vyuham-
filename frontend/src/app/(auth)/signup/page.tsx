import type { Metadata } from "next";

import { AuthHeading } from "@/features/auth/auth-heading";
import { SignupForm } from "@/features/auth/auth-form";
import { enabledProviders } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Create your free account",
  description:
    "Sign up free and turn Excel, CSV, PostgreSQL or MySQL data into a dashboard. Ask in plain English and get answers with charts. No card needed.",
  alternates: { canonical: "/signup" },
};

export default function SignupPage() {
  return (
    <>
      <AuthHeading
        title="Start making sense of your data."
        subtitle="Create your Vyuham account and turn your business data into answers you can verify."
      />
      <SignupForm providers={enabledProviders} />
    </>
  );
}
