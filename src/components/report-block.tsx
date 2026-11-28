import type { ReportType } from "@prisma/client";
import { ActionForm, Field, Submit } from "./form";
import { REPORT_LABELS } from "@/lib/server/cases";
import { canMarkSubmitted, type CountryProfile } from "@/lib/rules/country-profile";
import { aiNarrativeAction, narrativeAction, submittedAction } from "@/app/app/cases/actions";
import { ActionButton } from "./action-button";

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
        {r.submittedAt && ` · submitted ${r.submittedAt.toISOString().slice(0, 10)}, ref. ${r.submissionRef}`}
      </p>
      {r.type === "STR" && r.status !== "SUBMITTED" && (
        <ActionForm action={narrativeAction.bind(null, r.id, back)} className="space-y-2">
          {aiDrafted && <p className="text-xs"><span className="rounded border border-amber-500 px-1">AI-drafted</span> Review and correct every fact. The original AI text is kept with the report.</p>}
          <Field label="Narrative (edit before exporting)" name="narrative">
            <textarea name="narrative" rows={8} aria-label="Narrative" defaultValue={narrative} className="w-full rounded border border-border bg-transparent px-3 py-2 text-sm" />
          </Field>
          <Submit variant="secondary">Save draft</Submit>
        </ActionForm>
      )}
      {r.type === "STR" && r.status !== "SUBMITTED" && ai && <ActionButton action={aiNarrativeAction.bind(null, r.id, back)}>Draft narrative with AI</ActionButton>}
      {r.status !== "SUBMITTED" && (
        <>
          <a href={`/api/reports/${r.id}`} className="inline-block text-accent underline">Download file{recipient ? ` for ${recipient}` : ""}</a>
          {gate.allowed ? (
            <ActionForm action={submittedAction.bind(null, r.id, back)} className="space-y-2">
              <Field label="Reference or receipt number you got when sending" name="reference" required />
              {aiDrafted && (
                <>
                  <input type="hidden" name="aiDrafted" value="1" />
                  <label className="flex items-center gap-2"><input type="checkbox" name="reviewedAi" /> I reviewed and corrected the AI-drafted narrative</label>
                </>
              )}
              <Submit>Mark as sent</Submit>
            </ActionForm>
          ) : (
            <p className="text-amber-800 dark:text-amber-200">{gate.reason}</p>
          )}
        </>
      )}
    </div>
  );
}
