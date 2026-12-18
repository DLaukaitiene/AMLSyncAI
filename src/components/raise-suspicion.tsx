"use client";

import { ShieldAlert } from "lucide-react";
import { ActionForm, Field, Submit, type ActionState } from "./form";

/** "Something feels off" — available to every user on client and matter pages (spec §4.6). */
export function RaiseSuspicion({ action, inline = false }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState>; inline?: boolean }) {
  if (inline) return <SuspicionForm action={action} />;
  return (
    <details className="group rounded-xl open:border open:border-red-300 open:p-4 dark:open:border-red-800">
      <summary className="inline-flex cursor-pointer list-none items-center gap-2 rounded-full border-2 border-red-600 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-500 dark:text-red-300 dark:hover:bg-red-950 [&::-webkit-details-marker]:hidden">
        <ShieldAlert aria-hidden className="h-4 w-4" />Report a suspicion to the Compliance Officer
      </summary>
      <SuspicionForm action={action} />
    </details>
  );
}

function SuspicionForm({ action }: { action: (prev: ActionState, fd: FormData) => Promise<ActionState> }) {
  return (
      <ActionForm action={action} className="space-y-3">
        <p className="text-xs text-muted">
          Only the Compliance Officer will see this report. Never tell the client or anyone involved.
        </p>
        <Field label="What happened?" name="summary" required />
        <Field label="Why does it seem suspicious?" name="details" required />
        <Field label="Amount involved (EUR)" name="amountEUR" type="number" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="attempted" /> The transaction was attempted but did not go ahead</label>
        <Submit variant="secondary">Send report</Submit>
      </ActionForm>
  );
}
