import { ArrowRight } from "lucide-react";

import { TrackedLink } from "@/components/marketing/tracked-link";

/** One line of news in a bar across the top of the homepage. What it says: content/announcement.ts. */
export function Announcement({ text, href }: { text: string; href: string }) {
  return (
    <TrackedLink place="announcement" href={href} className="d-news">
      <span>{text}</span>
      <ArrowRight aria-hidden />
    </TrackedLink>
  );
}
