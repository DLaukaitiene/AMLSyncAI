import type { ReportType } from "@prisma/client";
import { ActionForm, Field, Submit } from "./form";
import { REPORT_LABELS } from "@/lib/server/cases";
import { canMarkSubmitted, type CountryProfile } from "@/lib/rules/country-profile";
import { aiNarrativeAction, narrativeAction, receiptAction, submittedAction } from "@/app/app/cases/actions";
import { ActionButton } from "./action-button";
import { AutosaveTextarea } from "./autosave-textarea";
import { Download } from "lucide-react";

const KIND: Record<ReportType, Parameters<typeof canMarkSubmitted>[1]> = {
  STR: "str", THRESHOLD: "threshold-report", CASH: "cash-report", DISCREPANCY: "discrepancy-report", SANCTIONS_NOTICE: "sanctions-notice", SUPERVISOR_NOTICE: "supervisor-notice",
};

/** One report: edit narrative (STR), export, mark submitted with a receipt reference. */
export function ReportBlock({
  r,
  narrative,
  aiDrafted,
  profile,
  back,
  ai = false,
  recipient,
}: {
  r: { id: string; type: ReportType; status: string; submissionRef: string | null; submittedAt: Date | null; createdAt: Date };
  narrative?: string;
  aiDrafted?: boolean;
  profile: CountryProfile;
  back: string;
  ai?: boolean;
  recipient?: string;
}) {
  const gate = canMarkSubmitted(profile, KIND[r.type]);
  return (
    <div className="space-y-3 rounded border border-border p-3 text-sm">
      <p>
        <strong>{REPORT_LABELS[r.type]}</strong> · {r.status === "DRAFT" ? "to send" : r.status.toLowerCase()} · created {r.createdAt.toISOString().slice(0, 10)}
        {r.submittedAt && ` · sent ${r.submittedAt.toISOString().slice(0, 10)}`}
      </p>
      {r.type === "STR" && r.status !== "SUBMITTED" && (
        <ActionForm action={narrativeAction.bind(null, r.id, back)} className="space-y-2">
          {aiDrafted && <p className="text-xs"><span className="rounded border border-amber-500 px-1">AI-drafted</span> Review and correct every fact. The original AI text is kept with the report.</p>}
          <Field label="Narrative (edit before exporting)" name="narrative" hint="Saved automatically.">
            <AutosaveTextarea name="narrative" rows={8} aria-label="Narrative" defaultValue={narrative} className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm" />
          </Field>
        </ActionForm>
      )}
      {r.type === "STR" && r.status !== "SUBMITTED" && ai && <ActionButton action={aiNarrativeAction.bind(null, r.id, back)}>Draft narrative with AI</ActionButton>}
      {r.status !== "SUBMITTED" ? (
        <div className="flex flex-wrap items-start gap-3">
          <a href={`/api/reports/${r.id}`} download className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-brand-ink hover:brightness-105" data-testid="report-download">
            <Download aria-hidden className="h-4 w-4" /> Download the report{recipient ? ` for ${recipient}` : ""}
          </a>
          {gate.allowed ? (
            <ActionForm action={submittedAction.bind(null, r.id, back)} className="flex flex-wrap items-center gap-3">
              {aiDrafted && (
                <>
                  <input type="hidden" name="aiDrafted" value="1" />
                  <label className="flex items-center gap-2"><input type="checkbox" name="reviewedAi" /> I reviewed and corrected the AI-drafted narrative</label>
                </>
              )}
              <Submit variant="secondary">Mark as sent</Submit>
            </ActionForm>
          ) : (
            <p className="text-amber-800 dark:text-amber-200">{gate.reason}</p>
          )}
        </div>
      ) : (
        <ReceiptForm r={r} back={back} />
      )}
    </div>
  );
}

/** After sending: the receipt the authority sends back, added whenever it arrives. */
export function ReceiptForm({ r, back }: { r: { id: string; submissionRef: string | null; submittedAt: Date | null }; back: string }) {
  return (
    <div className="flex flex-wrap items-end gap-3" data-testid="report-receipt">
      <p className="rounded-full bg-green-100 px-3 py-1 text-sm font-semibold text-green-900 dark:bg-green-900/40 dark:text-green-100">Sent {r.submittedAt ? r.submittedAt.toISOString().slice(0, 10) : ""}</p>
      <ActionForm action={receiptAction.bind(null, r.id, back)} className="flex flex-wrap items-end gap-2">
        <Field label="Receipt confirmation received" name="reference" defaultValue={r.submissionRef ?? ""} />
        <Submit variant="secondary">Save</Submit>
      </ActionForm>
    </div>
  );
}
