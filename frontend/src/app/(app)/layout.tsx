import { redirect } from "next/navigation";

import { BackendUnavailable } from "@/components/layout/backend-unavailable";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { MfaRequiredBanner } from "@/features/auth/mfa-required-banner";
import { VerifyEmailBanner } from "@/features/auth/verify-email-banner";
import { getSession } from "@/lib/api/server";
import { AppProviders } from "@/providers/app-providers";
import { AppTheme } from "@/providers/app-theme";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session.status === "signed-out") redirect("/login");
  if (session.status === "needs-onboarding") redirect("/onboarding");
  if (session.status === "backend-unavailable") return <BackendUnavailable detail={session.detail} />;
  const { user } = session;

  return (
    <AppTheme>
      <AppProviders user={user}>
        {/* .app-shell switches the whole document (portals included) to the app's tokens: see globals.css. */}
        <div className="app-shell flex min-h-screen bg-bg text-text">
          <Sidebar workspaceName={user.workspace.name} userName={user.name} />
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar workspaceName={user.workspace.name} userName={user.name} />
            {/* Workbench pages (SQL, pipeline canvas) opt out of this padding with PageContainer width="bleed". */}
            <main className="relative isolate flex flex-1 flex-col px-4 py-5 sm:px-6">
              <div className="app-glow" aria-hidden />
              <MfaRequiredBanner />
              <VerifyEmailBanner />
              {children}
            </main>
          </div>
        </div>
      </AppProviders>
    </AppTheme>
  );
}
