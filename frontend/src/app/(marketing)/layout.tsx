import { CookieNotice } from "@/components/marketing/cookie-notice";
import { ParticlesBackground } from "@/components/marketing/particles-background";
import { SmoothCursor } from "@/components/ui/smooth-cursor";
import { SiteProviders } from "@/providers/site-providers";

import "./site.css";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SiteProviders>
      {/* A quiet particle field, fixed behind every marketing page; it drifts upward and follows the pointer a little.
          Hidden for visitors who prefer reduced motion. */}
      <ParticlesBackground
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-10"
        quantity={55}
        color="#ffffff"
        size={0.5}
        staticity={40}
        ease={70}
        vy={-0.06}
      />
      {/* The lit sky behind the top of every marketing page; the homepage hero paints its own over it. */}
      <div className="site relative isolate">
        <div className="page-glow" aria-hidden />
        {children}
      </div>
      <CookieNotice />
      {/* An orange arrow that trails the pointer; mouse and trackpad only, off with reduced motion. */}
      <SmoothCursor />
    </SiteProviders>
  );
}
