"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm, Submit, type ActionState } from "@/components/form";
import { PROFESSIONS, contactOf, privilegeApplies, resolvePack, type Profession } from "@/lib/country-pack";

/** What a chip needs to show (serialisable from the server). */
export type ChipField = {
  title: string; display: string; sourceType: "EU" | "NATIONAL" | "TBC"; legalRef?: string; sourceUrl?: string; summary: string;
  verifiedAt?: string; verifiedBy?: string; possibleChange?: string; upcoming?: { display: string; effectiveFrom: string } | null; currentUntil?: string;
};

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/**
 * Source chip(s) for one value: where it comes from, and any dated change. Clicking opens a side panel
 * with the legal reference, the source link and when it was last verified. Text labels, not colour only.
 */
export function SourceChips({ f, national }: { f: ChipField; national: string }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  const chip = "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-tight hover:brightness-95 focus-visible:outline-2 focus-visible:outline-accent";
  const main = f.sourceType === "EU"
    ? { cls: "border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200", text: `EU rule${f.legalRef ? ` · ${f.legalRef}` : ""}`, tip: "Set by EU law, the same in every member state." }
    : f.sourceType === "NATIONAL"
      ? { cls: "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100", text: `${national} law${f.legalRef && f.legalRef.length < 28 ? ` · ${f.legalRef}` : ""}`, tip: "Set by national law or a national authority." }
      : { cls: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100", text: "To be confirmed", tip: "AMLSync is confirming this with local counsel" };
  const change = f.upcoming ? { text: `Changes ${day(f.upcoming.effectiveFrom)}`, tip: `${f.display}${f.currentUntil ? ` until ${day(f.currentUntil)}` : ""} → ${f.upcoming.display} from ${day(f.upcoming.effectiveFrom)}` }
    : f.possibleChange ? { text: `Changes ${day(f.possibleChange)}?`, tip: `A change is expected on ${day(f.possibleChange)}; AMLSync will update this when it's confirmed.` } : null;
  return (
    <>
      <span className="inline-flex flex-wrap gap-1">
        <button ref={opener} type="button" onClick={() => setOpen(true)} title={main.tip} className={`${chip} ${main.cls}`} data-testid={`chip-${f.sourceType}`}>{main.text}</button>
        {change && <button type="button" onClick={() => setOpen(true)} title={change.tip} className={`${chip} border-violet-300 bg-violet-50 text-violet-900 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-100`} data-testid="chip-change">{change.text}</button>}
      </span>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Source: ${f.title}`}>
          <button type="button" aria-label="Close" className="absolute inset-0 bg-black/30" onClick={() => { setOpen(false); opener.current?.focus(); }} tabIndex={-1} />
          <aside className="relative h-full w-full max-w-md space-y-4 overflow-y-auto bg-background p-5 text-sm shadow-[var(--shadow)]">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-lg font-semibold">{f.title}</h2>
              <button ref={closeRef} type="button" onClick={() => { setOpen(false); opener.current?.focus(); }} className="rounded-full border border-border px-3 py-1 text-xs">Close</button>
            </div>
            <p className="font-medium">{f.display}</p>
            <p className="text-muted">{f.summary}</p>
            <dl className="space-y-2">
              <div><dt className="text-xs text-muted">Source</dt><dd>{main.text}{f.sourceType === "TBC" ? " · AMLSync is confirming this with local counsel" : ""}</dd></div>
              {f.legalRef && <div><dt className="text-xs text-muted">Legal reference</dt><dd>{f.legalRef}</dd></div>}
              {f.sourceUrl && <div><dt className="text-xs text-muted">Link</dt><dd><a href={f.sourceUrl} target="_blank" rel="noreferrer" className="text-accent underline">{f.sourceUrl.replace(/^https?:\/\//, "")}</a></dd></div>}
              {change && <div><dt className="text-xs text-muted">Change</dt><dd>{change.tip}</dd></div>}
              <div><dt className="text-xs text-muted">Last verified</dt><dd>{f.verifiedAt ? day(f.verifiedAt) : "Not verified yet"}{f.verifiedBy ? ` · ${f.verifiedBy}` : ""}</dd></div>
            </dl>
          </aside>
        </div>
      )}
    </>
  );
}

/** "Report an error": a short form to AMLSync (what's wrong, and the source if known). */
export function ReportError({ action, label = "Report an error" }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs text-accent underline">{label}</button>
      {open && (
        <ActionForm action={action} className="absolute right-0 top-full z-30 mt-1 w-80 space-y-2 rounded-xl border border-border bg-background p-3 text-left text-sm shadow-[var(--shadow)]">
          <label className="block space-y-1"><span className="text-xs font-medium">What&apos;s wrong?</span><textarea name="message" rows={3} className="w-full rounded border border-border bg-transparent px-2 py-1" /></label>
          <label className="block space-y-1"><span className="text-xs font-medium">Source, if you have one (optional)</span><input name="source" className="w-full rounded border border-border bg-transparent px-2 py-1" placeholder="Link or law reference" /></label>
          <div className="flex items-center gap-2"><Submit variant="secondary">Send to AMLSync</Submit><button type="button" onClick={() => setOpen(false)} className="text-xs text-muted underline">Cancel</button></div>
        </ActionForm>
      )}
    </span>
  );
}

/** Profession chip with "Change": shows what changes (supervisor, report route, confidentiality) before saving. */
export function ProfessionChange({ action, memberState, current, today, canEdit }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; memberState: string; current: Profession; today: string; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [next, setNext] = useState<Profession>(current);
  const facts = (p: Profession) => {
    const pk = resolvePack(memberState, p, today);
    const via = pk.get<{ via: string | null }>("strRoute").current?.value.via;
    const fiu = contactOf(pk.get("fiu"))?.name ?? "the FIU";
    return { supervisor: contactOf(pk.get("supervisor"))?.name ?? "Not in the Country Pack yet", route: via === undefined ? `Directly to ${fiu}` : via ? `Through the ${via}` : `Directly to ${fiu}`, privilege: privilegeApplies(p) ? "Applies" : "Doesn't apply" };
  };
  const a = facts(current), b = facts(next);
  const rows = ([["AML supervisor", "supervisor"], ["Suspicion reports", "route"], ["Professional confidentiality", "privilege"]] as const).filter(([, k]) => a[k] !== b[k]);
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Your profession:</span>
        <span className="rounded-full bg-brand/20 px-3 py-0.5 font-semibold" data-testid="profession-chip">{PROFESSIONS[current].label}</span>
        {canEdit && !editing && <button type="button" onClick={() => setEditing(true)} className="text-xs text-accent underline">Change</button>}
      </p>
      {editing && (
        <ActionForm action={action} className="space-y-3 rounded-xl border border-border bg-surface p-3 text-sm">
          <label className="block space-y-1"><span className="text-xs font-medium">Profession</span>
            <select name="profession" value={next} onChange={(e) => setNext(e.target.value as Profession)} className="w-full rounded border border-border bg-background px-2 py-1.5" aria-label="Profession">
              {(Object.keys(PROFESSIONS) as Profession[]).map((p) => <option key={p} value={p}>{PROFESSIONS[p].label}</option>)}
            </select>
          </label>
          {next !== current && (rows.length ? (
            <div data-testid="profession-diff">
              <p className="text-xs font-semibold">What changes:</p>
              <ul className="mt-1 space-y-1">{rows.map(([label, k]) => <li key={k}><span className="text-muted">{label}:</span> <s className="text-muted">{a[k]}</s> → <strong>{b[k]}</strong></li>)}</ul>
            </div>
          ) : <p className="text-xs text-muted">Your supervisor and report route stay the same.</p>)}
          <div className="flex items-center gap-3"><Submit variant="primary">Save</Submit><button type="button" onClick={() => { setEditing(false); setNext(current); }} className="text-xs text-muted underline">Cancel</button></div>
        </ActionForm>
      )}
    </div>
  );
}
