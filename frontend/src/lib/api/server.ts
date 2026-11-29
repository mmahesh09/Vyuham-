import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import type { User } from "@/lib/api/client";

export const BACKEND_URL = (process.env.BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

/** How long a server-side call to the API may take before the page shows "API unavailable" instead of hanging. */
export const BACKEND_TIMEOUT_MS = 10_000;

/** What the person sees when the API fails: the internal address only in development, where it helps. */
function unavailable(problem: string): { status: "backend-unavailable"; detail: string } {
  console.error(`[api] ${problem} (${BACKEND_URL}/me)`);
  if (process.env.NODE_ENV === "production") return { status: "backend-unavailable", detail: `${problem}. Try again in a minute.` };
  return { status: "backend-unavailable", detail: `${problem} at ${BACKEND_URL}. Is the backend running?` };
}

export type SessionResult =
  | { status: "signed-in"; user: User }
  | { status: "signed-out" }
  /** Signed in, but no organization (so no workspace) yet: /onboarding creates one. */
  | { status: "needs-onboarding"; name: string; email: string }
  /** Signed in with Better Auth, but FastAPI could not be reached or failed. */
  | { status: "backend-unavailable"; detail: string };

/**
 * Server-side: who is calling, as FastAPI sees it. FastAPI validates Better Auth's session
 * cookie and creates the workspace on first sign-in.
 *
 * A backend outage is reported separately from "signed out": treating it as signed out
 * sends a just-logged-in user straight back to /login, which looks like login is broken.
 */
/** Better Auth's session cookie; the __Secure- prefix is used over HTTPS. Same names as backend/app/security.py. */
const SESSION_COOKIES = ["__Secure-better-auth.session_token", "better-auth.session_token"];

export const getSession = cache(async (): Promise<SessionResult> => {
  const jar = await cookies();
  if (!SESSION_COOKIES.some((name) => jar.get(name)?.value)) return { status: "signed-out" };
  const cookieHeader = jar.toString();
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/me`, { headers: { cookie: cookieHeader }, cache: "no-store", signal: AbortSignal.timeout(BACKEND_TIMEOUT_MS) });
  } catch (e) {
    const timedOut = e instanceof Error && e.name === "TimeoutError";
    return unavailable(timedOut ? "The API didn't answer in time" : "Couldn't connect to the API");
  }
  if (res.status === 401) return { status: "signed-out" };
  if (!res.ok) return unavailable(`The API answered ${res.status}`);
  // No workspace means no organization yet. (The API's needs_onboarding flag stays true until the optional
  // setup steps finish, so it isn't the gate.)
  const body = (await res.json()) as Omit<User, "workspace"> & { workspace: User["workspace"] | null };
  if (!body.workspace) return { status: "needs-onboarding", name: body.name, email: body.email };
  return { status: "signed-in", user: body as User };
});

/** The signed-in user with their workspace, or null. */
export async function getCurrentUser(): Promise<User | null> {
  const session = await getSession();
  return session.status === "signed-in" ? session.user : null;
}
