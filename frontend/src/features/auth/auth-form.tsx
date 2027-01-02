"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { LockKeyhole } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import { useForm, useWatch, type FieldValues, type Path, type UseFormSetError } from "react-hook-form";

import { READ_ONLY_SESSIONS } from "@/content/databases";
import type { SocialProvider } from "@/lib/auth";
import { ApiError } from "@/lib/api/client";

import { AuthField, FormError, FormNotice, OrDivider, PasswordRules, SubmitButton, textLink } from "./fields";
import { useForgotPassword, useLogin, useResetPassword, useSignup } from "./hooks";
import {
  forgotSchema,
  loginSchema,
  resetSchema,
  signupSchema,
  type ForgotInput,
  type LoginInput,
  type ResetInput,
  type SignupInput,
} from "./schemas";
import { PasskeyButton } from "./passkey-button";
import { SocialButtons } from "./social-buttons";

type Providers = Record<SocialProvider, boolean>;

/** Put a taken email on the email field; anything else becomes a form-level message. */
function applyServerError<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>) {
  // Anything but an ApiError means the request never got an answer.
  const message = err instanceof ApiError ? err.message : "Couldn't reach Vyuham. Check your connection and try again.";
  if (err instanceof ApiError && err.code?.startsWith("USER_ALREADY_EXISTS")) setError("email" as Path<T>, { message }, { shouldFocus: true });
  else setError("root", { message });
}

/** Sends one request at a time. The button only turns off on the next render, so a fast double click gets past it. */
function useOnce<T>(send: (values: T) => Promise<unknown>) {
  const busy = useRef(false);
  return async (values: T) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await send(values);
    } finally {
      busy.current = false;
    }
  };
}

const footer = "text-center text-sm text-muted";

export function LoginForm({ providers, initialError }: { providers: Providers; initialError?: string }) {
  const login = useLogin();
  const { register, handleSubmit, setError, formState } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors } = formState;
  const submit = useOnce((v: LoginInput) => login.mutateAsync(v).catch((e) => applyServerError(e, setError)));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <SocialButtons verb="Log in" enabled={providers} inline />
        <PasskeyButton />
      </div>
      <OrDivider />
      <form
        onSubmit={handleSubmit(submit)}
        className="flex flex-col gap-4"
        noValidate
      >
        <AuthField
          id="email"
          type="email"
          label="Email"
          placeholder="you@company.com"
          autoComplete="username webauthn"
          error={errors.email?.message}
          {...register("email")}
        />
        <AuthField
          id="password"
          type="password"
          label="Password"
          autoComplete="current-password"
          error={errors.password?.message}
          aside={
            <Link href="/forgot-password" className={`text-sm ${textLink}`}>
              Forgot password?
            </Link>
          }
          {...register("password")}
        />
        <FormError message={errors.root?.message ?? initialError} />
        <SubmitButton pending={login.isSuccess ? "One moment…" : login.isPending && "Logging in…"}>Log in</SubmitButton>
      </form>
      <p className="flex items-start gap-2.5 border-t border-line pt-5 text-[13px] leading-relaxed text-muted">
        <LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden />
        {/* SQL Server and Trino have no read-only session to open (backend/app/connectors), so they aren't named (src/content/databases.ts). */}
        Vyuham opens {READ_ONLY_SESSIONS} sessions as read-only.
      </p>
      <p className={footer}>
        Don&apos;t have an account?{" "}
        <Link href="/signup" className={textLink}>
          Create one free
        </Link>
      </p>
    </div>
  );
}

export function SignupForm({ providers }: { providers: Providers }) {
  const signup = useSignup();
  const { register, handleSubmit, setError, control, formState } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: "", company: "", email: "", password: "", consent: false },
  });
  const password = useWatch({ control, name: "password" });
  const { errors } = formState;
  const submit = useOnce((v: SignupInput) => signup.mutateAsync(v).catch((e) => applyServerError(e, setError)));

  return (
    <div className="flex flex-col gap-6">
      <SocialButtons verb="Sign up" enabled={providers} inline />
      <p className="-mt-3 text-center text-[13px] text-muted">
        By continuing with Google or Apple, you agree to the{" "}
        <Link href="/privacy" target="_blank" className={textLink}>
          Privacy Policy
        </Link>
        .
      </p>
      <OrDivider />
      <form
        onSubmit={handleSubmit(submit)}
        className="flex flex-col gap-4"
        noValidate
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <AuthField id="name" label="Full name" autoComplete="name" error={errors.name?.message} {...register("name")} />
          <AuthField
            id="company"
            label="Company name"
            aside={<span className="text-[13px] text-muted">Optional</span>}
            autoComplete="organization"
            error={errors.company?.message}
            {...register("company")}
          />
        </div>
        <AuthField
          id="email"
          type="email"
          label="Work email"
          placeholder="you@company.com"
          autoComplete="email"
          error={errors.email?.message}
          {...register("email")}
        />
        <AuthField
          id="password"
          type="password"
          label="Password"
          hint={<PasswordRules password={password} />}
          autoComplete="new-password"
          error={errors.password?.message}
          {...register("password")}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="consent" className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-relaxed text-muted">
            <input
              id="consent"
              type="checkbox"
              className="mt-1 size-4 shrink-0 accent-[var(--primary)]"
              aria-invalid={errors.consent ? true : undefined}
              aria-describedby={errors.consent ? "consent-error" : undefined}
              {...register("consent")}
            />
            <span>
              I am 18 or older. I agree that Vyuham may process my personal data as the{" "}
              <Link href="/privacy" target="_blank" className={textLink}>
                Privacy Policy
              </Link>{" "}
              describes, under India&apos;s DPDP Act, 2023. I can withdraw this consent at any time.
            </span>
          </label>
          {errors.consent && (
            <p id="consent-error" className="text-[13px] text-accent">
              {errors.consent.message}
            </p>
          )}
        </div>
        <FormError message={errors.root?.message} />
        <SubmitButton pending={signup.isSuccess ? "Account created. One moment…" : signup.isPending && "Creating your account…"}>
          Create free account
        </SubmitButton>
        <p className="text-center text-[13px] text-muted">Free during beta. No credit card required.</p>
      </form>
      <p className={footer}>
        Already have an account?{" "}
        <Link href="/login" className={textLink}>
          Log in
        </Link>
        <br />
        Not ready yet?{" "}
        <Link href="/try" className={textLink}>
          Try sample data
        </Link>
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const forgot = useForgotPassword();
  const { register, handleSubmit, setError, formState } = useForm<ForgotInput>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: "" },
  });
  const { errors } = formState;
  const submit = useOnce((v: ForgotInput) => forgot.mutateAsync(v).catch((e) => applyServerError(e, setError)));

  return (
    <div className="flex flex-col gap-6">
      {forgot.isSuccess ? (
        <FormNotice>
          If an account exists for <span className="font-medium text-text">{forgot.variables.email}</span>, a reset link is on its
          way. It expires in one hour.
        </FormNotice>
      ) : (
        <form
          onSubmit={handleSubmit(submit)}
          className="flex flex-col gap-4"
          noValidate
        >
          <AuthField
            id="email"
            type="email"
            label="Email"
            placeholder="you@company.com"
            autoComplete="email"
            error={errors.email?.message}
            {...register("email")}
          />
          <FormError message={errors.root?.message} />
          <SubmitButton pending={forgot.isPending && "Sending the link…"}>Send reset link</SubmitButton>
        </form>
      )}
      <p className={footer}>
        Remembered it?{" "}
        <Link href="/login" className={textLink}>
          Back to log in
        </Link>
      </p>
    </div>
  );
}

export function ResetPasswordForm({ token, initialError }: { token?: string; initialError?: string }) {
  const reset = useResetPassword();
  const { register, handleSubmit, setError, control, formState } = useForm<ResetInput>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "" },
  });
  const password = useWatch({ control, name: "password" });
  const { errors } = formState;
  const submit = useOnce((v: ResetInput) => reset.mutateAsync({ password: v.password, token: token ?? "" }).catch((e) => applyServerError(e, setError)));

  if (!token || initialError) {
    return (
      <div className="flex flex-col gap-6">
        <FormError message={initialError ?? "This reset link is incomplete. Request a new one."} />
        <Link href="/forgot-password" className={`text-center text-sm ${textLink}`}>
          Request a new link
        </Link>
      </div>
    );
  }

  if (reset.isSuccess) {
    return (
      <div className="flex flex-col gap-6">
        <FormNotice>Your password has been changed. Log in with your new password.</FormNotice>
        <Link href="/login" className="flex h-11 items-center justify-center rounded-lg bg-primary text-[15px] font-medium text-primary-foreground">
          Go to log in
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit(submit)}
      className="flex flex-col gap-4"
      noValidate
    >
      <AuthField
        id="password"
        type="password"
        label="New password"
        hint={<PasswordRules password={password} />}
        autoComplete="new-password"
        error={errors.password?.message}
        {...register("password")}
      />
      <FormError message={errors.root?.message} />
      <SubmitButton pending={reset.isPending && "Saving your password…"}>Set new password</SubmitButton>
    </form>
  );
}
