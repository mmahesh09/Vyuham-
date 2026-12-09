import { Analytics } from "@vercel/analytics/next";
import type { Metadata } from "next";
import "./globals.css";

import { displayFont, inter, jetbrainsMono, mulish } from "@/lib/fonts";
import { SITE_URL, RSS_ALTERNATE } from "@/lib/site";
import { RootProviders } from "@/providers/root-providers";

const SITE_NAME = "Vyuham";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: `${SITE_NAME}: analytics and data engineering in one workspace`,
    template: `%s | ${SITE_NAME}`,
  },
  description:
    "Analytics and data engineering on one copy of your data: plain-English answers, SQL pipelines, self-refreshing tables, masking and an audit log.",
  applicationName: SITE_NAME,
  // Lets feed readers find the blog from any page.
  alternates: { types: RSS_ALTERNATE },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // next-themes sets the theme class on <html> before hydration.
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.variable} ${mulish.variable} ${displayFont.variable} ${jetbrainsMono.variable} antialiased`}>
        <RootProviders>{children}</RootProviders>
        <Analytics />
      </body>
    </html>
  );
}
