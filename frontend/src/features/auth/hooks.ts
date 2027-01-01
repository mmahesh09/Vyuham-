"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import posthog from "@/lib/analytics";

import { api, ApiError, type User } from "@/lib/api/client";
import { authClient } from "@/lib/auth-client";
import type { SocialProvider } from "@/lib/auth";

import { PRIVACY_VERSION } from "@/lib/legal";
import type { ForgotInput, LoginInput, SignupInput } from "./schemas";

export const authKeys = { me: ["auth", "me"] as const };

/** Better Auth error codes we show in our own words; anything else uses its message. */
const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password don't match. Try again, or reset your password.",
  USER_ALREADY_EXISTS: "This email already has an account. Log in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "This email already has an account. Log in instead.",
  INVALID_TOKEN: "This reset link is invalid or has expired. Request a new one.",
  INVALID_CODE: "That code didn't work. Check your authenticator app and try again.",
  INVALID_BACKUP_CODE: "That backup code didn't work, or it has already been used.",
  INVALID_TWO_FACTOR_COOKIE: "Your sign-in timed out. Log in again.",
  ACCOUNT_TEMPORARILY_LOCKED: "Too many wrong codes. Wait 15 minutes, then try again.",
  AUTH_CANCELLED: "Passkey sign-in was cancelled.",
  AUTHENTICATION_FAILED: "That passkey isn't registered here. Log in with your password, then add it under Profile.",
  PASSKEY_NOT_FOUND: "That passkey isn't registered here. Log in with your password, then add it under Profile.",
  REGISTRATION_CANCELLED: "Adding the passkey was cancelled.",
  PREVIOUSLY_REGISTERED: "This device already has a passkey for your account.",
  PASSWORD_COMPROMISED: "This password has appeared in a data breach. Please choose a different one.",
};

type AuthResult<T> = { data: T | null; error: { message?: string; status: number; code?: string } | null };

/** Turn Better Auth's `{ data, error }` result into a thrown ApiError. */
async function unwrap<T>(call: Promise<AuthResult<T>>): Promise<T> {
  const { data, error } = await call;
  if (error) {
    if (error.status === 429) throw new ApiError(429, "Too many tries. Wait a minute, then try again.", error.code);
    const message = (error.code && MESSAGES[error.code]) || error.message || "Something went wrong. Please try again.";
    throw new ApiError(error.status, message, error.code);
  }
  return data as T;
}

export function authErrorMessage(code: string | undefined | null) {
  if (!code) return undefined;
  return MESSAGES[code] ?? "Sign-in didn't go through. Please try again.";
}

export function useMe() {
  return useQuery({ queryKey: authKeys.me, queryFn: () => api<User>("/me") });
}

/** Where to go once signed in: back to the invite link the person came from, so they accept it before the app creates a workspace. */
function afterSignIn() {
  let invite: string | null = null;
  try {
    invite = sessionStorage.getItem("vyuham:pending-invite");
  } catch {}
  return invite ? `/invite/${invite}` : "/home";
}

/** Shared success path: go to the app and let the server load the user + workspace. */
function useOnSignedIn() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return () => {
    queryClient.removeQueries({ queryKey: authKeys.me });
    router.replace(afterSignIn());
    router.refresh();
  };
}

export function useLogin() {
  const router = useRouter();
  const onSignedIn = useOnSignedIn();
  return useMutation({
    mutationFn: (input: LoginInput) => unwrap(authClient.signIn.email(input)),
    onSuccess: (data) => {
      // Two-factor is on: Better Auth hasn't created a session yet, it wants a code first.
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) router.push("/login/two-factor");
      else {
        if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture("user_logged_in", { method: "password" });
        onSignedIn();
      }
    },
  });
}

/** Second sign-in step: a code from the authenticator app, or one of the backup codes. */
export function useVerifyTwoFactor() {
  const onSignedIn = useOnSignedIn();
  return useMutation({
    mutationFn: ({ code, backup, trustDevice }: { code: string; backup: boolean; trustDevice: boolean }) =>
      unwrap<unknown>(
        backup ? authClient.twoFactor.verifyBackupCode({ code, trustDevice }) : authClient.twoFactor.verifyTotp({ code, trustDevice }),
      ),
    onSuccess: (_data, vars) => {
      if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) {
        posthog.capture("user_logged_in", { method: vars.backup ? "backup_code" : "totp", two_factor: true });
      }
      onSignedIn();
    },
  });
}

/** Sign in with a passkey (Face ID, Windows Hello, a security key…). `autoFill` serves the browser's passkey suggestions. */
export function usePasskeySignIn() {
  const onSignedIn = useOnSignedIn();
  return useMutation({
    mutationFn: (opts?: { autoFill?: boolean }) => unwrap<unknown>(authClient.signIn.passkey(opts)),
    onSuccess: () => {
      if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture("user_logged_in", { method: "passkey" });
      onSignedIn();
    },
  });
}

export function useSignup() {
  const onSignedIn = useOnSignedIn();
  return useMutation({
    mutationFn: ({ consent: _consent, ...input }: SignupInput) =>
      unwrap(authClient.signUp.email({ ...input, company: input.company || undefined, privacyConsentVersion: PRIVACY_VERSION })),
    onSuccess: () => {
      if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture("user_signed_up", { method: "email" });
      onSignedIn();
    },
  });
}

/** Redirects the browser to Google / Apple; comes back to /home (or the pending invite), or to /login?error=… */
export function useSocialSignIn() {
  return useMutation({
    mutationFn: (provider: SocialProvider) =>
      unwrap(authClient.signIn.social({ provider, callbackURL: afterSignIn(), errorCallbackURL: "/login" })),
  });
}

export function useForgotPassword() {
  return useMutation({
    mutationFn: ({ email }: ForgotInput) => unwrap(authClient.requestPasswordReset({ email, redirectTo: "/reset-password" })),
  });
}

export function useResetPassword() {
  return useMutation({
    mutationFn: ({ password, token }: { password: string; token: string }) =>
      unwrap(authClient.resetPassword({ newPassword: password, token })),
  });
}

export function useLogout() {
  const router = useRouter();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(authClient.signOut()),
    // Clear the persisted identity only after Better Auth has ended the authenticated session.
    onSuccess: () => {
      if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) {
        posthog.capture("user_logged_out");
        posthog.reset();
      }
    },
    onSettled: () => {
      queryClient.clear();
      router.replace("/login");
      router.refresh();
    },
  });
}
