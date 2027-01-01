"use client";

import { useRouter } from "next/navigation";
import posthog from "@/lib/analytics";
import { useState } from "react";

import { AuthHeading } from "@/features/auth/auth-heading";
import { AuthField, FormError, SubmitButton } from "@/features/auth/fields";
import { api, ApiError } from "@/lib/api/client";

/** Setup is one form: name the organization. /start then brings in the first data. */
export function Setup({ firstName, company }: { firstName: string; company: string }) {
  const router = useRouter();
  return (
    <>
      <AuthHeading title="Set up your organization" subtitle={`Welcome, ${firstName}. Name your company and we'll create your first workspace.`} />
      <OrganizationForm initialCompany={company} onCreated={() => router.push("/start")} />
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
