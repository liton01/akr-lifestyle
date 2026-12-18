"use client";

import { Reply, Send } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/ui/client";
import { Alert } from "@/components/ui/feedback";
import { FieldError, Textarea } from "@/components/ui/form";
import { useActionForm } from "@/components/ui/use-action-form";
import type { ActionResult } from "@/lib/action-result";
import { replyMessageAction } from "@/server/actions/admin/store";

/**
 * Reply box under a contact message: staff write an answer and it is emailed to the customer.
 * The box closes after a successful send; the page then lists the reply under the message.
 */
export function ContactReply({ messageId, customerName, customerEmail, emailReady }: { messageId: string; customerName: string; customerEmail: string; emailReady: boolean }) {
  const { state, pending, formProps } = useActionForm<ActionResult>(replyMessageAction);
  const [open, setOpen] = useState(false);
  const [handled, setHandled] = useState(state);
  const id = useId();

  // Close the box once a reply has gone out (state updates during render, so no effect is needed).
  if (state !== handled) {
    setHandled(state);
    if (state?.ok) setOpen(false);
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <Reply className="h-4 w-4" aria-hidden="true" />
          Reply
        </Button>
        {state?.ok && state.message ? (
          <span role="status" className="text-sm text-success">
            {state.message}
          </span>
        ) : null}
      </div>
    );
  }

  const fieldError = state && !state.ok ? state.fieldErrors?.reply : undefined;
  return (
    <form {...formProps} className="space-y-3" noValidate>
      <input type="hidden" name="id" value={messageId} />
      <label htmlFor={`${id}-reply`} className="block text-sm text-muted">
        Reply to <span className="font-medium text-ink">{customerName}</span> &lt;{customerEmail}&gt;
      </label>
      {!emailReady ? (
        <Alert tone="warning">Email sending isn&apos;t set up yet, so replies can&apos;t be delivered. Add the SMTP settings to the server&apos;s environment first.</Alert>
      ) : null}
      <Textarea
        id={`${id}-reply`}
        name="reply"
        rows={5}
        maxLength={5000}
        required
        autoFocus
        placeholder={`Write your reply to ${customerName}…`}
        aria-invalid={Boolean(fieldError)}
        aria-describedby={fieldError ? `${id}-error` : undefined}
      />
      <FieldError id={`${id}-error`} messages={fieldError} />
      {state && !state.ok && !fieldError ? <Alert tone="danger">{state.message}</Alert> : null}
      <div className="flex flex-wrap items-center gap-2">
        <SubmitButton pending={pending} pendingText="Sending…" size="sm">
          <Send className="h-4 w-4" aria-hidden="true" />
          Send reply
        </SubmitButton>
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </Button>
        <span className="text-xs text-muted">The customer can answer by replying to the email.</span>
      </div>
    </form>
  );
}
