import Link from "next/link";
import { redirect } from "next/navigation";

import { Logo } from "@/components/layout/logo";
import { AuthVisual } from "@/features/auth/auth-visual";
import { getSession } from "@/lib/api/server";
import { SiteProviders } from "@/providers/site-providers";

const legalLink = "transition-colors hover:text-text";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session.status === "signed-in") redirect("/home");
  if (session.status === "needs-onboarding") redirect("/onboarding");
  return (
    <SiteProviders switchable>
      <main className="grid min-h-screen lg:grid-cols-2">
        <section className="relative isolate flex flex-col px-4 py-6 sm:px-8">
          <header className="flex items-center justify-between">
            <Logo />
          </header>
          <div className="flex flex-1 items-center justify-center py-10">
            <div className="auth-rise w-full max-w-[420px]">{children}</div>
          </div>
          <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-2.5 text-[13px] text-muted">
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
