"use client";

import { MessageSquarePlus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import posthog from "@/lib/analytics";
import { useState } from "react";

import { InlineAlert } from "@/components/app/inline-alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

import { useCreateTicket, type Category } from "./api";
import { feedbackSubject, FEEDBACK_KINDS, type FeedbackKind } from "./feedback";

const MIN = 10; // support_schemas.py TicketIn.body
const PLACEHOLDER: Record<FeedbackKind, string> = {
  bug: "What did you do, what did you expect, and what happened instead?",
  feature: "What would you like to do, and what do you do today?",
  usability: "What was confusing, slow or hard to find?",
  general: "Anything you'd like us to know.",
};

/** "Feedback" in the top bar. It files a support request, so it reaches the staff inbox and replies come back to the person. */
export function FeedbackButton() {
  const pathname = usePathname();
  const send = useCreateTicket();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [text, setText] = useState("");
  const [withPage, setWithPage] = useState(true);
  const [problem, setProblem] = useState<string>();

  const change = (next: boolean) => {
    setOpen(next);
    if (next && send.isSuccess) send.reset(); // a new message after one was sent; an unsent draft is kept
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (body.length < MIN) return setProblem(`Please write at least ${MIN} characters, so we can understand it.`);
    setProblem(undefined);
    send.mutate(
      { subject: feedbackSubject(kind, body), body, category: FEEDBACK_KINDS[kind].category satisfies Category, page_url: withPage ? pathname : undefined },
      {
        onSuccess: () => {
          setText("");
          if (process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim()) posthog.capture("feedback_submitted", { kind });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger
        render={
          <button
            type="button"
            aria-label="Send feedback"
            className="flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-text"
          />
        }
      >
        <MessageSquarePlus className="size-4" strokeWidth={1.75} aria-hidden />
        <span className="max-md:hidden">Feedback</span>
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        {send.isSuccess ? (
          <div role="status" className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Thank you, we have your feedback</DialogTitle>
              <DialogDescription>It has reached the team’s inbox. If we reply, you’ll find the answer in Help &amp; support.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setOpen(false)}>Done</Button>
              <Button variant="outline" nativeButton={false} render={<Link href={`/support/${send.data.id}`} onClick={() => setOpen(false)} />}>
                See your message
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Send feedback</DialogTitle>
              <DialogDescription>
                It goes to the Vyuham team. People in your workspace can also see it in Help &amp; support.
              </DialogDescription>
            </DialogHeader>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[13px] font-medium text-text">What kind of feedback is it?</legend>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(FEEDBACK_KINDS) as FeedbackKind[]).map((k) => (
                  <label
                    key={k}
                    className={cn(
                      "flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13px] transition-colors focus-within:ring-2 focus-within:ring-ring/50",
                      k === kind ? "border-primary bg-primary/[0.06] text-text" : "border-line text-muted hover:border-line-strong hover:text-text",
                    )}
                  >
                    <input type="radio" name="feedback-kind" value={k} checked={k === kind} onChange={() => setKind(k)} className="size-3.5 shrink-0 accent-primary" />
                    {FEEDBACK_KINDS[k].label}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="feedback-text" className="text-[13px] font-medium text-text">
                Your message
              </label>
              <Textarea
                id="feedback-text"
                rows={5}
                maxLength={10_000}
                value={text}
                onChange={(e) => (setText(e.target.value), setProblem(undefined))}
                placeholder={PLACEHOLDER[kind]}
                aria-invalid={!!problem || undefined}
                aria-describedby={problem ? "feedback-problem feedback-hint" : "feedback-hint"}
              />
              {problem && (
                <p id="feedback-problem" role="alert" className="text-[12.5px] text-accent">
                  {problem}
                </p>
              )}
              <p id="feedback-hint" className="text-[12px] text-faint">
                Please leave out passwords, connection details and customer data.
              </p>
            </div>
            <label className="flex items-start gap-2 text-[13px] text-muted">
              <Checkbox checked={withPage} onCheckedChange={(v) => setWithPage(v === true)} className="mt-0.5" />
              <span className="min-w-0">
                Include the page I&apos;m on <span className="break-all font-mono text-[12px] text-faint">{pathname}</span>
              </span>
            </label>
            {send.isError && <InlineAlert>{send.error.message} Your message is still here, so you can try again.</InlineAlert>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link href="/support" onClick={() => setOpen(false)} className="text-[13px] text-muted underline-offset-4 hover:text-text hover:underline">
                Need help instead?
              </Link>
              <Button type="submit" disabled={send.isPending}>
                {send.isPending ? "Sending…" : "Send feedback"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
