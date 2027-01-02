import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { breadcrumbs, JsonLd, webPage } from "@/components/marketing/json-ld";
import { WaitlistForm, WaitlistFrame } from "@/components/marketing/waitlist";
import { openGraph, WAITLIST_OPEN } from "@/lib/site";

const TITLE = "Join the Vyuham Waitlist | Early Access";
const DESCRIPTION =
  "Join the Vyuham early access waitlist and be among the first to experience a unified data engineering, analytics, machine learning and AI platform.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/waitlist" },
  openGraph: openGraph("/waitlist", TITLE, DESCRIPTION),
};

const step = (i: number) => ({ "--i": i }) as React.CSSProperties;

export default function WaitlistPage() {
  if (!WAITLIST_OPEN) notFound();
  return (
    <WaitlistFrame>
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [webPage("/waitlist", TITLE, DESCRIPTION), breadcrumbs([["Home", "/"], ["Waitlist", "/waitlist"]])] }} />
      <p className="wl__badge wl__rise">
        Vyuham Early Access
      </p>
      <h1 className="wl__rise" style={step(1)}>
        Something Powerful Is Coming.
      </h1>
      <p className="wl__second wl__rise" style={step(2)}>
        Be Among the First.
      </p>
      <p className="wl__lead wl__rise" style={step(3)}>
        Get early access to what comes next in Vyuham: AI Studio, Agent Studio and machine learning. Data engineering and analytics are free to use today.
      </p>
      <WaitlistForm />
      <p className="wl__fine">
        Want to start now? <Link href="/signup">Use Vyuham free</Link>
      </p>
      <p className="wl__fine">
        We use your details only to write to you about early access. You can unsubscribe in every email. See our <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </WaitlistFrame>
  );
}
