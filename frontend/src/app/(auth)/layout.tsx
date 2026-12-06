import Link from "next/link";
import { redirect } from "next/navigation";

import { Logo } from "@/components/layout/logo";
import { AuthVisual } from "@/features/auth/auth-visual";
import { getSession } from "@/lib/api/server";
import { SiteProviders } from "@/providers/site-providers";

const legalLink = "transition-colors hover:text-muted";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session.status === "signed-in") redirect("/home");
  if (session.status === "needs-onboarding") redirect("/onboarding");
  return (
    <SiteProviders>
      <main className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <section className="relative isolate flex flex-col px-4 py-6 sm:px-8">
          <div className="page-glow" aria-hidden />
          <header className="flex items-center justify-between">
            <Logo />
          </header>
          <div className="flex flex-1 items-center justify-center py-10">
            <div className="auth-rise w-full max-w-[400px]">{children}</div>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-2.5 text-[12.5px] text-faint">
            <span>© {new Date().getFullYear()} Vyuham</span>
            <nav aria-label="Legal" className="flex gap-5">
              <Link href="/privacy" className={legalLink}>
                Privacy
              </Link>
              <Link href="/terms" className={legalLink}>
                Terms
              </Link>
              <Link href="/help" className={legalLink}>
                Help
              </Link>
            </nav>
          </footer>
        </section>
        <AuthVisual className="hidden lg:flex" />
      </main>
    </SiteProviders>
  );
}
