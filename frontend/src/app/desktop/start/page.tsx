import { enabledProviders, type SocialProvider } from "@/lib/auth";

import { BackToLogin, DesktopStep } from "../desktop-step";
import { StartSocial } from "./start-social";

export const metadata = { title: "Sign in to the desktop app" };

/**
 * Opened in the system browser by the desktop app's Google/Apple button. Sends the browser to the provider, which
 * returns to /desktop/handoff.
 */
export default async function DesktopStart({ searchParams }: { searchParams: Promise<{ provider?: string }> }) {
  const { provider } = await searchParams;
  if (!provider || !(provider in enabledProviders) || !enabledProviders[provider as SocialProvider]) {
    return <DesktopStep title="This sign-in isn't available" text="Use your email and password in the Vyuham app instead." action={<BackToLogin />} />;
  }
  return <StartSocial provider={provider as SocialProvider} />;
}
