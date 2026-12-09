import Link from "next/link";

/** One state of a desktop sign-in step: a heading, a line of text, and an optional action. */
export function DesktopStep({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <>
      <h1 className="font-display text-[22px] font-semibold text-text">{title}</h1>
      <p role="status" className="text-[14.5px] leading-relaxed text-muted">
        {text}
      </p>
      {action}
    </>
  );
}

export function BackToLogin() {
  return (
    <Link href="/login" className="btn-primary flex min-h-11 items-center justify-center rounded-full px-5 text-[15px] font-medium">
      Back to log in
    </Link>
  );
}
