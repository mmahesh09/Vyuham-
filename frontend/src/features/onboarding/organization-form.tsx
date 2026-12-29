"use client";

import { ChevronRight, Database, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import posthog from "posthog-js";
import { useState } from "react";

import { AuthHeading } from "@/features/auth/auth-heading";
import { AuthField, FormError, SubmitButton, textLink } from "@/features/auth/fields";
import { api, ApiError } from "@/lib/api/client";

const WAYS_IN = [
  { href: "/connections?connect=postgres", icon: Database, title: "Connect a database", text: "Paste a connection URL and pick tables. Vyuham only reads." },
  { href: "/data", icon: FileSpreadsheet, title: "Upload a file", text: "Excel, CSV, JSON or Parquet, up to 10 MB." },
];

/** Setup in two steps: name the organization, then choose how the first data comes in. */
export function Setup({ firstName, company }: { firstName: string; company: string }) {
  const [created, setCreated] = useState(false);
  return created ? (
    <>
      <AuthHeading title="Bring in your data" subtitle="Your workspace is ready. Pick a way in; you can add the other later." />
      <ul className="flex flex-col gap-3">
        {WAYS_IN.map(({ href, icon: Icon, title, text }) => (
          <li key={href}>
            <Link href={href} className="group flex items-center gap-4 rounded-lg border border-line-strong bg-surface p-4 transition-colors hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight">
              <Icon className="size-5 shrink-0 text-highlight" aria-hidden />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[15px] font-medium text-text">{title}</span>
                <span className="text-[13px] leading-relaxed text-muted">{text}</span>
              </span>
              <ChevronRight className="ml-auto size-4 shrink-0 text-faint group-hover:text-text" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-sm text-muted">
        <Link href="/home" className={textLink}>
          Look around first
        </Link>
      </p>
    </>
  ) : (
    <>
      <AuthHeading title="Set up your organization" subtitle={`Welcome, ${firstName}. Name your company and we'll create your first workspace.`} />
      <OrganizationForm initialCompany={company} onCreated={() => setCreated(true)} />
    </>
  );
}

/** Creates the organization and its first workspace, then finishes setup. The key makes a double submit update, not duplicate. */
function OrganizationForm({ initialCompany, onCreated }: { initialCompany: string; onCreated: () => void }) {
  const [creationKey] = useState(() => crypto.randomUUID().replace(/-/g, ""));
  const [company, setCompany] = useState(initialCompany);
  const [workspace, setWorkspace] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company.trim()) return setError("Enter your company or organization name.");
    setPending(true);
    setError(undefined);
    try {
      await api("/onboarding/organization", {
        method: "POST",
        body: JSON.stringify({
          creation_key: creationKey,
          company_name: company.trim(),
          workspace_name: workspace.trim() || null,
        }),
      });
      // The invite and personalize steps have no screens yet; mark setup done so the flag stays truthful.
      await api("/onboarding/complete", { method: "POST" });
      if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture("organization_created");
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <AuthField
        id="company"
        label="Company or organization"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
        maxLength={120}
        autoComplete="organization"
        autoFocus
        required
      />
      <AuthField
        id="workspace"
        label="First workspace name"
        aside={<span className="text-xs text-faint">Optional</span>}
        placeholder={company.trim() ? `${company.trim()} workspace` : "e.g. Finance"}
        value={workspace}
        onChange={(e) => setWorkspace(e.target.value)}
        maxLength={120}
      />
      <FormError message={error} />
      <SubmitButton ready={!!company.trim()} pending={pending}>
        Create organization
      </SubmitButton>
    </form>
  );
}
