import type { Viewport } from "next";

import { CookieConsent } from "@/components/marketing/cookie-consent";
import { EnquiryWidget } from "@/components/marketing/enquiry-widget";
import { HeadlineReveal } from "@/components/marketing/headline-reveal";
import { UmamiAnalytics } from "@/components/marketing/site-analytics";
import { SmoothScroll } from "@/components/marketing/smooth-scroll";
import { SiteProviders } from "@/providers/site-providers";

import "./site.css";

/** The phone's status bar takes the page's own black; SiteProviders changes it for the off-white theme. */
export const viewport: Viewport = { themeColor: "#0a0a0b" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SiteProviders switchable>
      {/* First in the page, so the keyboard reaches the choice before anything else */}
      <CookieConsent />
      <div className="site relative isolate">
        {children}
      </div>
      <EnquiryWidget />
      <SmoothScroll />
      <HeadlineReveal />
      <UmamiAnalytics />
    </SiteProviders>
  );
}
