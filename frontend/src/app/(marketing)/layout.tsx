import type { Viewport } from "next";
import Script from "next/script";

import { CookieNotice } from "@/components/marketing/cookie-notice";
import { EnquiryWidget } from "@/components/marketing/enquiry-widget";
import { HeadlineReveal } from "@/components/marketing/headline-reveal";
import { SmoothScroll } from "@/components/marketing/smooth-scroll";
import { SiteProviders } from "@/providers/site-providers";

import "./site.css";

/** The phone's status bar takes the page's own black; SiteProviders changes it for the off-white theme. */
export const viewport: Viewport = { themeColor: "#0a0a0b" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SiteProviders switchable>
      <div className="site relative isolate">
        {children}
      </div>
      <EnquiryWidget />
      <CookieNotice />
      <SmoothScroll />
      <HeadlineReveal />
      {/* Public pages only: Umami records page addresses, and share, invite and password-reset links carry secret tokens. */}
      <Script defer src="https://cloud.umami.is/script.js" data-website-id="302e3d69-6660-4fe6-9240-42d9a692e9b3" />
    </SiteProviders>
  );
}
