import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { BackendUnavailable } from "@/components/layout/backend-unavailable";
import { Logo } from "@/components/layout/logo";
import { Setup } from "@/features/onboarding/organization-form";
import { getSession } from "@/lib/api/server";
import { getAuth } from "@/lib/auth";

export const metadata: Metadata = { title: "Set up your organization", robots: { index: false } };

/** First stop after signing up: name the organization, which creates it and its first workspace. */
export default async function OnboardingPage() {
  const session = await getSession();
  if (session.status === "signed-out") redirect("/login");
  if (session.status === "signed-in") redirect("/home");
  if (session.status === "backend-unavailable") return <BackendUnavailable detail={session.detail} />;

  // The company typed at sign-up, if any, so nobody enters it twice.
  const account = await (await getAuth()).api.getSession({ headers: await headers() });

  return (
    <main className="relative isolate flex min-h-screen flex-col px-4 py-6 sm:px-8">
      <div className="page-glow" aria-hidden />
      <header className="flex items-center justify-between">
        <Logo />
      </header>
      <div className="flex flex-1 items-center justify-center py-12">
        <div className="w-full max-w-[380px]">
          <Setup firstName={session.name.split(" ")[0] || "there"} company={account?.user.company ?? ""} />
        </div>
      </div>
    </main>
  );
}
