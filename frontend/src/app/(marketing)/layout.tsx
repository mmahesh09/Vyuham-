import { ParticlesBackground } from "@/components/marketing/particles-background";
import { SiteProviders } from "@/providers/site-providers";

/**
 * Runs before the first paint: marks the page `motion-ok` unless the visitor asked for reduced motion,
 * so entrance animations (the hero's anime.js timeline) start hidden instead of flashing in.
 */
const MOTION_FLAG = `try{if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("motion-ok")}catch(e){}`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MOTION_FLAG }} />
      <SiteProviders>
        {/* Site-wide particle field, fixed behind every marketing page. */}
        <ParticlesBackground
          aria-hidden
          className="pointer-events-none fixed inset-0 -z-10"
          quantity={60}
          color="#ffffff"
          size={0.45}
          staticity={30}
          ease={60}
        />
        {children}
      </SiteProviders>
    </>
  );
}
