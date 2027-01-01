import type { Metadata } from "next";
import "./globals.css";

import { VercelAnalytics } from "@/components/marketing/site-analytics";
import { displayFont, jetbrainsMono, textFont } from "@/lib/fonts";
import { DEFINITION } from "@/content/platform";
import { SITE_URL, RSS_ALTERNATE } from "@/lib/site";
import { RootProviders } from "@/providers/root-providers";

const SITE_NAME = "Vyuham";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME}: the unified enterprise data and AI platform`,
    template: `%s | ${SITE_NAME}`,
  },
  description: DEFINITION,
  applicationName: SITE_NAME,
  // Lets feed readers find the blog from any page.
  alternates: { types: RSS_ALTERNATE },
  // Ownership codes from each search engine's own site, set in Vercel (docs/seo/search-engines.md). No tag without one.
  verification: {
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    yandex: process.env.YANDEX_SITE_VERIFICATION || undefined,
    other: process.env.BING_SITE_VERIFICATION ? { "msvalidate.01": process.env.BING_SITE_VERIFICATION } : undefined,
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // next-themes sets the theme class on <html> before hydration.
    <html lang="en" suppressHydrationWarning>
      <body className={`${textFont.variable} ${displayFont.variable} ${jetbrainsMono.variable} antialiased`}>
        <RootProviders>{children}</RootProviders>
        <VercelAnalytics />
      </body>
    </html>
  );
}
