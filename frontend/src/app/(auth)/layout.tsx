import { redirect } from "next/navigation";

import { Logo } from "@/components/layout/logo";
import { AuthVisual } from "@/features/auth/auth-visual";
import { getSession } from "@/lib/api/server";
import { SiteProviders } from "@/providers/site-providers";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session.status === "signed-in") redirect("/home");
  if (session.status === "needs-onboarding") redirect("/onboarding");
  return (
    <SiteProviders>
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="flex flex-col px-4 py-6 sm:px-8">
        <header className="flex items-center justify-between">
          <Logo />
        </header>
        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[380px]">{children}</div>
        </div>
      </section>
      <AuthVisual className="hidden lg:flex" />
    </main>
    </SiteProviders>
  );
}
