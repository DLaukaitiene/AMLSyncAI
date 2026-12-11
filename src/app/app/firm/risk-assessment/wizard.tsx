"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ActionButton } from "@/components/action-button";
import type { ActionState } from "@/components/form";
import { AREAS, CONTROLS, QUESTIONS, STEPS, openQuestions, toScoringAnswers, visible, type Meta, type Question } from "@/lib/firm/bwra";
import { CONTROL_QUESTIONS, NOT_SURE, assess } from "@/lib/firm/risk-assessment";
import { PROFESSIONS, type Profession } from "@/lib/country-pack/professions";
import { t } from "@/lib/i18n";

type Summary = { clients: number; people: number; companies: number; lastAddedDays: number | null; transactions12m: number; screened: number; companiesWithOwners: number; sampleClients: number };
export type Change = { label: string; from: string; to: string; up: boolean };
type Run = { id: string; status: string; readiness: string | null; coveragePct: number | null; path: string | null; snapshot: string | null; snapshotClients: number | null; checkedBy: string | null; checkedAt: string | null };

const LEVEL_CLS: Record<string, string> = { Low: "text-green-700 dark:text-green-400", Medium: "text-amber-700 dark:text-amber-300", High: "text-red-700 dark:text-red-300", "Very high": "text-red-800 dark:text-red-200" };
const chipBase = "rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-accent";
const chipOn = "border-accent bg-accent text-white";
const chipOff = "border-border bg-background hover:border-accent";

/** Side panel with the plain explanation and legal reference behind "Why we ask". */
function WhyPanel({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => { ref.current?.focus(); const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k); }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Close" tabIndex={-1} className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="relative h-full w-full max-w-md space-y-3 overflow-y-auto bg-background p-5 text-sm shadow-[var(--shadow)]">
        <div className="flex items-start justify-between gap-3"><h2 className="text-lg font-semibold">{title}</h2><button ref={ref} type="button" onClick={onClose} className="rounded-full border border-border px-3 py-1 text-xs">Close</button></div>
        <p>{text}</p>
      </aside>
    </div>
  );
}

export function BwraWizard(props: {
  run: Run; meta: Meta; profession: Profession; summary: Summary; changes: Change[]; canEdit: boolean; canApprove: boolean;
  nationalReviewed: boolean; eddCases: string[]; hrefs: Record<string, string>;
  setReadiness: (r: "COMPLETE" | "PARTIAL" | "NONE", cov: number | null, path: "A" | "B") => Promise<ActionState>;
  saveAnswer: (key: string, value: number | number[], reason?: string) => Promise<ActionState>;
  unchanged: (() => Promise<ActionState>) | null;
  check: (fd?: FormData) => Promise<ActionState>;
  approve: (fd?: FormData) => Promise<ActionState>;
}) {
  const { run, profession, summary, canEdit } = props;
  const [meta, setMeta] = useState<Meta>(props.meta);
  useEffect(() => setMeta(props.meta), [props.meta]);
  // Ask every time a draft starts. Also ask again if it was answered with no clients and clients were added since.
  const neverAnswered = !Object.values(props.meta).some((m) => m.source === "USER");
  const needsCheck = !run.readiness || (run.snapshotClients === 0 && (summary.clients > 0 || (run.readiness === "NONE" && neverAnswered && !run.coveragePct && run.path === "B")));
  const [step, setStep] = useState<number>(needsCheck ? -1 : 0); // -1 = Step 1, the data check
  const [why, setWhy] = useState<Question | null>(null);
  const [saving, startSaving] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState(true);
  const [choice, setChoice] = useState<"COMPLETE" | "PARTIAL" | "NONE" | "NONE_LATER" | null>(null);
  const [coverage, setCoverage] = useState(run.coveragePct ?? 60);


  const answers = useMemo(() => toScoringAnswers(meta, profession), [meta, profession]);
  const result = useMemo(() => assess(answers, props.nationalReviewed, props.eddCases), [answers, props.nationalReviewed, props.eddCases]);
  const open = openQuestions(meta, profession);
  const estClients = run.readiness === "PARTIAL" && run.coveragePct ? Math.round((summary.clients * 100) / run.coveragePct) : null;

  const save = (key: string, value: number | number[], reason?: string) => {
    setError(null);
    const prev = meta;
    setMeta({ ...meta, [key]: { ...meta[key], source: meta[key]?.source === "CALCULATED" && JSON.stringify(meta[key]?.calcValue) === JSON.stringify(value) ? "CALCULATED" : "USER", value, overrideReason: reason ?? meta[key]?.overrideReason } });
    startSaving(async () => { const r = await props.saveAnswer(key, value, reason); if (r?.error) { setError(r.error); setMeta(prev); } });
  };

  // ---------- Step 0 ----------
  if (step === -1) {
    const fullCount = QUESTIONS.filter((q) => visible(q, profession)).length + CONTROLS.filter((c) => c.kind !== "enforced").length;
    const fromDataCount = QUESTIONS.filter((q) => visible(q, profession) && !q.calculable).length + CONTROLS.filter((c) => c.kind === "ask").length;
    const go = (r: "COMPLETE" | "PARTIAL" | "NONE", path: "A" | "B") => startSaving(async () => { const x = await props.setReadiness(r, r === "PARTIAL" ? coverage : null, path); if (x?.error) setError(x.error); else setStep(0); });
    return (
      <section className="space-y-5" data-testid="bwra-step0">
        <p className="text-sm font-medium">Step 1 of 7 · Data check</p>
        <div className="space-y-1"><h2 className="text-2xl font-semibold">{t("bwra.s0.title")}</h2><p className="text-muted">{t("bwra.s0.pick")}</p></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Clients" value={String(summary.clients)} sub={`people ${summary.people} · companies ${summary.companies}${summary.lastAddedDays !== null ? ` · last added ${summary.lastAddedDays === 0 ? "today" : `${summary.lastAddedDays} days ago`}` : ""}`} />
          <Stat label="Payments recorded" value={String(summary.transactions12m)} sub="in the last 12 months" />
          <Stat label="Screening run on" value={`${summary.screened} of ${summary.clients}`} sub="clients" />
          <Stat label="Ownership recorded" value={`${summary.companiesWithOwners} of ${summary.companies}`} sub="companies" />
        </div>
        {summary.sampleClients > 0 && <p className="text-sm text-muted" data-testid="bwra-sample-note">Sample data isn&apos;t counted: {summary.sampleClients} sample client{summary.sampleClients === 1 ? "" : "s"} left out, so made-up clients never shape your real assessment.</p>}
        {props.unchanged && canEdit && <button type="button" onClick={() => startSaving(async () => { const x = await props.unchanged!(); if (x?.error) setError(x.error); else setStep(0); })} className="text-sm text-accent underline">Unchanged since the last review: use the same answer</button>}
        <div className={`grid gap-3 ${summary.clients === 0 ? "md:grid-cols-2" : "md:grid-cols-3"}`} role="radiogroup" aria-label={t("bwra.s0.title")}>
          {(summary.clients === 0
            ? ([
                ["NONE", t("bwra.s0.new"), `Answer all ${fullCount} questions yourself.`],
                ["NONE_LATER", t("bwra.s0.notYet"), `Answer all ${fullCount} yourself, or import them first.`],
              ] as const)
            : ([
                ["COMPLETE", t("bwra.s0.yes"), `We fill in most answers. You answer about ${fromDataCount}.`],
                ["PARTIAL", t("bwra.s0.some"), "We fill in what we can."],
                ["NONE", t("bwra.s0.no"), `Answer all ${fullCount} questions yourself.`],
              ] as const)).map(([k, l, sub]) => (
            <button key={k} type="button" role="radio" aria-checked={choice === k} disabled={!canEdit} onClick={() => setChoice(k)}
              className={`flex gap-3 rounded-2xl border p-4 text-left transition hover:shadow-[var(--shadow)] disabled:cursor-not-allowed ${choice === k ? "border-accent bg-accent/5 ring-2 ring-accent" : "border-border hover:border-accent"}`}>
              <span aria-hidden className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${choice === k ? "border-accent" : "border-muted"}`}>{choice === k && <span className="h-2.5 w-2.5 rounded-full bg-accent" />}</span>
              <span className="space-y-1"><span className="block text-sm font-semibold">{l}</span><span className="block text-sm text-muted">{sub}</span></span>
            </button>
          ))}
        </div>
        {choice === "PARTIAL" && (
          <div className="space-y-2 rounded-xl border border-border p-4 text-sm">
            <label className="block space-y-1"><span className="font-medium">{t("bwra.s0.share")}</span>
              <input type="range" min={10} max={100} step={10} value={coverage} onChange={(e) => setCoverage(Number(e.target.value))} className="w-full" aria-valuetext={`${coverage}%`} /></label>
            <p>About <strong>{coverage}%</strong>{coverage >= 70 ? " · we fill in what we can." : <span className="text-amber-700 dark:text-amber-300"> · under 70%, you answer every question.</span>}</p>
          </div>
        )}
        {(choice === "NONE_LATER" || choice === "PARTIAL" || (choice === "NONE" && summary.clients > 0)) && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-4 text-sm" data-testid="bwra-import">
            <span>{t("bwra.s0.hint")}</span>
            <a href="/app/remediation" target="_blank" rel="noreferrer" className="rounded-full border border-border px-4 py-1.5 font-medium hover:border-accent">Import clients</a>
            <a href="/app/transactions/import" target="_blank" rel="noreferrer" className="rounded-full border border-border px-4 py-1.5 font-medium hover:border-accent">Import transactions</a>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {choice === "COMPLETE" && <button type="button" onClick={() => go("COMPLETE", "A")} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink">Continue: fill in from our data</button>}
          {choice === "PARTIAL" && <button type="button" onClick={() => go("PARTIAL", coverage >= 70 ? "A" : "B")} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink">{coverage >= 70 ? "Continue: fill in from our data" : "Continue"}</button>}
          {(choice === "NONE" || choice === "NONE_LATER") && <button type="button" onClick={() => go("NONE", "B")} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink">Continue</button>}
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      </section>
    );
  }

  const name = STEPS[step];
  const area = AREAS.find((a) => a.id === name);
  const basisLine = run.path === "A" && run.snapshot ? `Based on AMLSync data · ${summary.clients} clients${estClients ? ` of about ${estClients}` : ""} · ${run.snapshot}` : "Based on your estimates";

  const questionCard = (q: Question) => {
    const m = meta[q.key];
    const calc = m?.calcValue !== undefined && m.source !== "PREFILLED";
    const val = m?.value;
    const isMulti = !!q.multi;
    const ticked = (Array.isArray(val) ? val : []) as number[];
    const chips = (onPick: (v: number | number[]) => void, current: number | number[] | undefined) => (
      <div className="flex flex-wrap gap-2" role={isMulti ? "group" : "radiogroup"} aria-label={q.label}>
        {isMulti ? (
          <>
            <button type="button" disabled={!canEdit} aria-pressed={Array.isArray(current) && current.length === 0} onClick={() => onPick([])} className={`${chipBase} ${Array.isArray(current) && current.length === 0 ? chipOn : chipOff}`}>None of these</button>
            {q.options.map((o, i) => { const on = Array.isArray(current) && current.includes(i); return <button key={o} type="button" disabled={!canEdit} aria-pressed={on} onClick={() => onPick(on ? (current as number[]).filter((x) => x !== i) : [...((current as number[]) ?? []), i].sort())} className={`${chipBase} ${on ? chipOn : chipOff}`}>{o}</button>; })}
          </>
        ) : (
          <>
            {q.options.map((o, i) => <button key={o} type="button" role="radio" aria-checked={current === i} disabled={!canEdit} onClick={() => onPick(i)} className={`${chipBase} ${current === i ? chipOn : m?.suggested === i && current === undefined ? "border-accent border-dashed bg-background" : chipOff}`}>{o}</button>)}
            <button type="button" role="radio" aria-checked={current === NOT_SURE} disabled={!canEdit} onClick={() => onPick(NOT_SURE)} title={t("bwra.notSureHint")} className={`${chipBase} ${current === NOT_SURE ? chipOn : chipOff}`}>{t("bwra.notSure")}</button>
          </>
        )}
      </div>
    );
    return (
      <QuestionShell key={q.key} q={q} profession={profession} onWhy={() => setWhy(q)} muted={calc && m?.source === "CALCULATED"} testId={`q-${q.key}`}>
        {calc ? (
          <CalcAnswer label={isMulti ? (ticked.length ? ticked.map((i) => q.options[i]).join(" · ") : "None") : q.options[(m!.value as number)] ?? t("bwra.notSure")} basis={m!.calcBasis ?? ""} href={props.hrefs[q.key]} partial={estClients ? `Based on ${summary.clients} of ~${estClients} clients` : null}
            overridden={m!.source === "USER" ? `${m!.answeredBy ?? "You"} changed it: ${m!.overrideReason}` : null}
            onReset={() => save(q.key, m!.calcValue!)} canEdit={canEdit}
            editor={(reason, close) => chips((v) => { if (!reason.trim()) { setError("Give a reason first."); return; } save(q.key, v, reason); close(); }, val)} />
        ) : (
          <div className="space-y-2">
            {m?.suggested !== undefined && val === undefined && <p className="text-xs"><span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-900 dark:bg-sky-900/40 dark:text-sky-100">{m.suggestedWhy}</span> Tap the dashed answer to confirm, or choose another.</p>}
            {q.calculable && run.path === "A" && <p className="text-xs text-muted">{t("bwra.notEnough")}</p>}
            {chips((v) => save(q.key, v), val)}
            {val === NOT_SURE && <p className="text-xs text-muted">{t("bwra.notSureHint")}</p>}
          </div>
        )}
      </QuestionShell>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
      <div className="min-w-0 space-y-4">
        {/* Mobile risk meter */}
        <details className="rounded-xl border border-border p-3 text-sm lg:hidden"><summary className="cursor-pointer font-semibold">Risk so far: <span className={LEVEL_CLS[result.overallResidual]}>{result.overallResidual}</span></summary><Meter result={result} /></details>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="font-medium">{t("bwra.step", { n: step + 2, total: STEPS.length + 1, q: `${open.length} question${open.length === 1 ? "" : "s"}` })}</p>
          <p className="text-xs text-muted" aria-live="polite">{saving ? "Saving…" : "All answers saved"}</p>
        </div>
        <nav className="flex flex-wrap gap-1 text-xs" aria-label="Steps">
          {canEdit && <button type="button" onClick={() => setStep(-1)} className="rounded-full border border-border px-3 py-1">Data check</button>}
          {STEPS.map((sId, i) => <button key={sId} type="button" onClick={() => setStep(i)} aria-current={i === step ? "step" : undefined} className={`rounded-full border px-3 py-1 ${i === step ? "border-accent font-semibold" : "border-border"}`}>{AREAS.find((a) => a.id === sId)?.label ?? "Review"}</button>)}
        </nav>
        {run.path === "B" && banner && <div className="flex items-start justify-between gap-3 rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100"><p>{t("bwra.b.banner")}</p><button type="button" onClick={() => setBanner(false)} aria-label="Dismiss" className="text-xs underline">Dismiss</button></div>}
        {run.path === "A" && props.changes.length > 0 && step === 0 && (
          <section className="space-y-1 rounded-xl border border-border p-3 text-sm" data-testid="bwra-changes">
            <p className="font-semibold">{t("bwra.changed")}</p>
            <ul>{props.changes.map((c) => <li key={c.label}>{c.label}: {c.from} → <strong>{c.to}</strong>{c.up ? <span className="text-red-700 dark:text-red-300"> ⚠ risk up</span> : ""}</li>)}</ul>
          </section>
        )}
        {error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}

        {area && <div className="space-y-3">{QUESTIONS.filter((q) => q.area === area.id && visible(q, profession)).map(questionCard)}</div>}

        {name === "review" && (
          <div className="space-y-4" data-testid="bwra-review">
            <p className="text-sm text-muted">{basisLine}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {result.groups.map((g) => (
                <div key={g.group} className="space-y-1 rounded-xl border border-border p-3 text-sm">
                  <p className="font-semibold">{AREAS.find((a) => a.group === g.group)?.label} · <span className={LEVEL_CLS[g.inherent]}>{g.inherent}</span></p>
                  <ul className="list-disc pl-5 text-xs text-muted">{g.drivers.slice(0, 2).map((d) => <li key={d}>{d}</li>)}{!g.drivers.length && <li>No high-risk factors</li>}</ul>
                </div>
              ))}
            </div>
            <div className="space-y-2 rounded-xl border border-border p-3 text-sm" data-testid="bwra-controls">
              <p className="font-semibold">What you do to reduce risk</p>
              <ul className="space-y-1">
                {CONTROLS.filter((c) => c.kind !== "ask").map((c) => {
                  const m = meta[c.key];
                  const v = (m?.value as number | undefined) ?? (c.kind === "enforced" ? 2 : 0);
                  return <li key={c.key} className="flex flex-wrap items-baseline justify-between gap-2"><span>{v === 2 ? "✓" : "⚠"} {c.label}{v < 2 && m?.calcBasis ? <span className="text-xs text-muted"> · {m.calcBasis}</span> : null}</span>{v < 2 && c.href && <Link href={c.href} className="text-xs text-accent underline">Set it up</Link>}</li>;
                })}
              </ul>
              {CONTROLS.filter((c) => c.kind === "ask").map((c) => (
                <div key={c.key} className="space-y-1 border-t border-border pt-2" data-testid={`q-${c.key}`}>
                  <p className="font-medium">{CONTROL_QUESTIONS.find((x) => x.id === c.key)?.text ?? c.label}</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={c.label}>
                    {([["Yes", 2], ["No", 0]] as const).map(([l, v]) => <button key={l} type="button" role="radio" aria-checked={meta[c.key]?.value === v} disabled={!canEdit} onClick={() => save(c.key, v)} className={`${chipBase} ${meta[c.key]?.value === v ? chipOn : chipOff}`}>{l}</button>)}
                  </div>
                </div>
              ))}
            </div>
            <p className="text-sm">Overall risk after these controls: <strong className={LEVEL_CLS[result.overallResidual]}>{result.overallResidual}</strong></p>
            {Object.entries(meta).some(([, m]) => m.overrideReason) && (
              <div className="text-sm"><p className="font-semibold">Changed calculated answers</p><ul className="list-disc pl-5 text-xs">{Object.entries(meta).filter(([, m]) => m.overrideReason).map(([k, m]) => <li key={k}>{QUESTIONS.find((q) => q.key === k)?.label ?? k}: {m.overrideReason} ({m.answeredBy})</li>)}</ul></div>
            )}
            {open.length > 0 ? (
              <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100" data-testid="bwra-open">
                <p className="font-semibold">Still to answer before you can finish:</p>
                <ul className="list-disc pl-5">
                  {open.map((k) => {
                    const q = QUESTIONS.find((x) => x.key === k);
                    const at = q ? STEPS.indexOf(q.area as (typeof STEPS)[number]) : STEPS.indexOf("review");
                    const where = q ? AREAS.find((a) => a.id === q.area)?.label : "on this page";
                    return <li key={k}>{q?.label ?? CONTROL_QUESTIONS.find((c) => c.id === k)?.text ?? k} {at === step ? <span className="text-xs">(above)</span> : <button type="button" onClick={() => setStep(at)} className="text-xs underline">Go to {where}</button>}</li>;
                  })}
                </ul>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border p-3 text-sm">
                <span>1. Compliance Officer checks{run.checkedAt ? ` ✓ (${run.checkedBy}, ${run.checkedAt})` : ""}</span>
                {run.status === "DRAFT" && canEdit && <ActionButton action={props.check} variant="primary">Mark as checked</ActionButton>}
                <span>2. Compliance Manager approves</span>
                {run.status === "PENDING_APPROVAL" && (props.canApprove ? <ActionButton action={props.approve} variant="primary">Approve</ActionButton> : <span className="text-muted">Waiting for the Compliance Manager</span>)}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-between">
          <button type="button" disabled={step === 0 && !canEdit} onClick={() => setStep(step - 1)} className="rounded-full border border-border px-4 py-1.5 text-sm disabled:opacity-40">Back</button>
          {step < STEPS.length - 1 && <button type="button" onClick={() => setStep(step + 1)} className="rounded-full bg-brand px-5 py-1.5 text-sm font-semibold text-brand-ink">Next</button>}
        </div>
      </div>
      <aside className="hidden lg:block"><div className="sticky top-20 space-y-2 rounded-xl border border-border p-3 text-sm"><p className="font-semibold">Risk so far</p><Meter result={result} /></div></aside>
      {why && <WhyPanel title={why.label} text={why.why} onClose={() => setWhy(null)} />}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted">{label}</p><p className="text-2xl font-semibold">{value}</p><p className="text-xs text-muted">{sub}</p></div>;
}

function Meter({ result }: { result: ReturnType<typeof assess> }) {
  return (
    <ul className="space-y-1" data-testid="risk-meter">
      {result.groups.map((g) => <li key={g.group} className="flex justify-between gap-2"><span>{AREAS.find((a) => a.group === g.group)?.label}</span><strong className={LEVEL_CLS[g.inherent]}>{g.inherent}</strong></li>)}
      <li className="flex justify-between gap-2 border-t border-border pt-1"><span>Overall, after controls</span><strong className={LEVEL_CLS[result.overallResidual]}>{result.overallResidual}</strong></li>
    </ul>
  );
}

function QuestionShell({ q, profession, onWhy, muted, testId, children }: { q: Question; profession: Profession; onWhy: () => void; muted?: boolean; testId: string; children: React.ReactNode }) {
  return (
    <section className={`space-y-2 rounded-2xl border p-4 text-sm ${muted ? "border-border bg-surface" : "border-border bg-background"}`} data-testid={testId}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">{q.label}{q.star ? <span className="sr-only"> (always asked)</span> : null}</h3>
        <button type="button" onClick={onWhy} className="shrink-0 text-xs text-accent underline">{t("bwra.why")}</button>
      </div>
      <p className="text-xs text-muted">{q.help(profession)}</p>
      {children}
      {void PROFESSIONS}
    </section>
  );
}

function CalcAnswer({ label, basis, href, partial, overridden, onReset, canEdit, editor }: { label: string; basis: string; href?: string; partial: string | null; overridden: string | null; onReset: () => void; canEdit: boolean; editor: (reason: string, close: () => void) => React.ReactNode }) {
  const [edit, setEdit] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <div className="space-y-2">
      <p className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-800 dark:bg-slate-700 dark:text-slate-100">{t("bwra.fromData")}</span><strong>{label}</strong></p>
      <p className="text-xs text-muted">{basis}{href && <> · <Link href={href} className="text-accent underline">View clients</Link></>}</p>
      {partial && <p className="text-xs text-amber-700 dark:text-amber-300">{partial}</p>}
      {overridden && <p className="text-xs">{overridden} {canEdit && <button type="button" onClick={onReset} className="text-accent underline">Use the calculated answer</button>}</p>}
      {canEdit && !edit && <button type="button" onClick={() => setEdit(true)} className="text-xs text-accent underline">{partial ? "Adjust estimate" : t("bwra.notRight")}</button>}
      {edit && (
        <div className="space-y-2 rounded-xl border border-border p-3">
          <label className="block space-y-1"><span className="text-xs font-medium">Why isn&apos;t it right? (kept in the record)</span><input value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded border border-border bg-transparent px-2 py-1 text-sm" /></label>
          {editor(reason, () => setEdit(false))}
          <button type="button" onClick={() => setEdit(false)} className="text-xs text-muted underline">Cancel</button>
        </div>
      )}
    </div>
  );
}
