import type { Metadata } from "next";

import { AuthHeading } from "@/features/auth/auth-heading";
import { LoginForm } from "@/features/auth/auth-form";
import { enabledProviders } from "@/lib/auth";
import { openGraph } from "@/lib/site";

const TITLE = "Log in";
const DESCRIPTION =
  "Log in to Vyuham to ask questions about your spreadsheets and open your dashboards.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/login" },
  robots: { index: false, follow: true },
  openGraph: openGraph("/login", TITLE, DESCRIPTION),
};

/** Better Auth sends social sign-in failures back here as ?error=<code>. */
const SOCIAL_ERRORS: Record<string, string> = {
  access_denied: "Sign-in was cancelled.",
  account_not_linked: "This email already has an account. Log in with your password instead.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const initialError = error ? (SOCIAL_ERRORS[error] ?? "Sign-in didn't go through. Please try again.") : undefined;
  return (
    <>
      <AuthHeading
        title="Welcome back"
        subtitle="Sign in to continue exploring your data with confidence."
      />
      <LoginForm providers={enabledProviders} initialError={initialError} />
    </>
  );
}
