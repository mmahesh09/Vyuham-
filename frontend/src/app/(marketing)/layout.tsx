import { CookieNotice } from "@/components/marketing/cookie-notice";
import { HeadlineReveal } from "@/components/marketing/headline-reveal";
import { SmoothScroll } from "@/components/marketing/smooth-scroll";
import { SiteProviders } from "@/providers/site-providers";

import "./site.css";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SiteProviders>
      {/* The lit sky behind the top of every marketing page; the homepage hero paints its own over it. */}
      <div className="site relative isolate">
        <div className="page-glow" aria-hidden />
        {children}
      </div>
      <CookieNotice />
      <SmoothScroll />
      <HeadlineReveal />
    </SiteProviders>
  );
}
