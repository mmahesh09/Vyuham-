import type { Viewport } from "next";

import { CookieNotice } from "@/components/marketing/cookie-notice";
import { EnquiryWidget } from "@/components/marketing/enquiry-widget";
import { HeadlineReveal } from "@/components/marketing/headline-reveal";
import { SmoothScroll } from "@/components/marketing/smooth-scroll";
import { SiteProviders } from "@/providers/site-providers";

import "./site.css";

/** The phone's status bar takes the page's own black. */
export const viewport: Viewport = { themeColor: "#000000" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SiteProviders switchable>
      {/* The lit sky behind the top of every marketing page; the homepage hero paints its own over it. */}
      <div className="site relative isolate">
        <div className="page-glow" aria-hidden />
        {children}
      </div>
      <EnquiryWidget />
      <CookieNotice />
      <SmoothScroll />
      <HeadlineReveal />
    </SiteProviders>
  );
}
