import { SiteProviders } from "@/providers/site-providers";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <SiteProviders>{children}</SiteProviders>;
}
