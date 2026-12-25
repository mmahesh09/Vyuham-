import { ArrowRight } from "lucide-react";

import { TrackedLink } from "@/components/marketing/tracked-link";
import { AnimatedShinyText } from "@/components/ui/animated-shiny-text";

/** One line of news above the headline, with a shine that sweeps across it. What it says: content/announcement.ts. */
export function Announcement({ text, href }: { text: string; href: string }) {
  return (
    <TrackedLink place="announcement" href={href} className="d-news">
      <AnimatedShinyText className="mx-0 max-w-none truncate text-(--d-news) dark:text-(--d-news)">{text}</AnimatedShinyText>
      <ArrowRight aria-hidden />
    </TrackedLink>
  );
}
