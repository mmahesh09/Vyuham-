import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import "./globals.css";

import { displayFont, inter, jetbrainsMono } from "@/lib/fonts";
import { SITE_URL, RSS_ALTERNATE } from "@/lib/site";
import { RootProviders } from "@/providers/root-providers";

const SITE_NAME = "Vyuham";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME}: the unified enterprise data and AI platform`,
    template: `%s | ${SITE_NAME}`,
  },
  description:
    "One platform for data engineering, analytics and BI, AI, workflow automation, operations and governance. Connect your own databases, run Vyuham in our cloud or on your own server, and keep control of your data.",
  applicationName: SITE_NAME,
  // Lets feed readers find the blog from any page.
  alternates: { types: RSS_ALTERNATE },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // next-themes sets the theme class on <html> before hydration.
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${displayFont.variable} ${jetbrainsMono.variable} antialiased`}>
        <RootProviders>{children}</RootProviders>
        <Analytics />
      </body>
    </html>
  );
}
