"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, Clock, ListChecks, MessageSquareText, XCircle } from "lucide-react";
import { drawQuiz, type Section } from "@/lib/training/catalog";
import { LessonBlockView } from "@/components/training/lesson-blocks";
import type { CompleteResult } from "../actions";

type Q = { id: string; q: string; options: string[] };

/**
 * Training player: illustrated lessons one at a time, a "what would you do?" scenario, then the quiz
 * and the signed attestation. Back/Next stay in the same place on every step; progress is saved.
 */
export function Player(p: {
  title: string; summary: string; lengthMin: number; sections: Section[]; scenario: { q: string; a: string }; pool: Q[]; ask: number;
  startSection: number; done: boolean; userName: string; passMark: number; attestation: string; seed: number;
  saveProgress: (section: number) => Promise<void>; complete: (answers: Record<string, number>, confirmed: boolean) => Promise<CompleteResult>;
}) {
  const steps = [...p.sections.map((s) => s.title), "What would you do?", ...(p.done ? [] : ["Quiz"])];
  const total = steps.length;
  const scenarioStep = p.sections.length, quizStep = p.done ? -1 : p.sections.length + 1;
  const [i, setI] = useState(Math.min(p.startSection, total - 1));
  const [seen, setSeen] = useState(() => Array.from({ length: Math.min(p.startSection, total - 1) + 1 }, (_, n) => n));
  const [showAnswer, setShowAnswer] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const quiz = drawQuiz(p.pool, p.seed + attempt, p.ask);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<CompleteResult | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, start] = useTransition();
  const go = (n: number) => {
    setI(n);
    setSeen((s) => (s.includes(n) ? s : [...s, n]));
    if (!p.done) start(() => p.saveProgress(n));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const review = new Map((result?.review ?? []).map((r) => [r.id, r]));
  const marked = !!result?.review && !result.passed;

  if (result?.completionId) return (
    <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-green-300 bg-green-50 p-8 text-center dark:border-green-800 dark:bg-green-950/40" data-testid="training-done">
      <CheckCircle2 aria-hidden className="mx-auto h-12 w-12 text-green-700 dark:text-green-300" />
      <h1 className="text-2xl">Well done</h1>
      <p>You passed with {result.score}% and signed the attestation. Your certificate is saved for inspections.</p>
      <p className="flex flex-wrap justify-center gap-3">
        <a href={`/api/docs/training-certificate/${result.completionId}`} className="rounded-full bg-brand px-5 py-2 font-semibold text-brand-ink hover:brightness-105">Download certificate</a>
        <Link href="/app/firm/training" className="rounded-full border border-border px-5 py-2 hover:border-accent">Back to My Training</Link>
      </p>
    </div>
  );

  return (
    <div className="max-w-4xl space-y-5">
      <Link href="/app/firm/training" className="text-sm text-accent underline">← My Training</Link>

      <header className="space-y-2">
        <h1 className="text-3xl">{p.title}</h1>
        <p className="text-muted">{p.summary}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span className="inline-flex items-center gap-1"><Clock aria-hidden className="h-3.5 w-3.5" />About {p.lengthMin} min</span>
          <span>{p.sections.length} {p.sections.length === 1 ? "lesson" : "lessons"} · a scenario{p.done ? "" : ` · a quiz (pass mark ${p.passMark}%)`}</span>
          <span>{p.done ? "Completed: you can read it again any time" : "Your progress is saved"}</span>
        </p>
        <div className="flex items-center gap-3 pt-1">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={i + 1} aria-label="Progress">
            <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${((i + 1) / total) * 100}%` }} />
          </div>
          <span className="text-xs font-semibold tabular-nums">{i + 1} / {total}</span>
        </div>
      </header>

      <div className="overflow-hidden rounded-2xl border border-border shadow-[var(--shadow-card)]">
        <nav aria-label="Steps" className="overflow-x-auto border-b border-border bg-surface px-3 py-2">
          <ol className="flex gap-1.5">
            {steps.map((t, n) => (
              <li key={n}>
                <button type="button" onClick={() => go(n)} aria-current={n === i ? "step" : undefined}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition ${n === i ? "bg-navy text-white dark:bg-brand dark:text-brand-ink" : "text-muted hover:bg-background hover:text-foreground"}`}>
                  {n === quizStep ? <ListChecks aria-hidden className="h-3.5 w-3.5" /> : n === scenarioStep ? <MessageSquareText aria-hidden className="h-3.5 w-3.5" /> : seen.includes(n) && n !== i ? <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-green-600" /> : <span className="tabular-nums">{n + 1}.</span>}
                  {t}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="space-y-6 p-5 sm:p-7">
          {i < p.sections.length && (
            <>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-accent">Lesson {i + 1} of {p.sections.length}</p>
                <h2 className="text-2xl">{p.sections[i].title}</h2>
              </div>
              {p.sections[i].blocks.map((b, n) => <LessonBlockView key={n} block={b} />)}
            </>
          )}

          {i === scenarioStep && (
            <section className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-accent">Scenario</p>
                <h2 className="text-2xl">What would you do?</h2>
              </div>
              <div className="rounded-2xl bg-navy p-6 text-lg text-white">{p.scenario.q}</div>
              <p className="text-sm text-muted">Think about your answer first, then compare.</p>
              <div className="min-h-[3rem]">
                {showAnswer
                  ? <p className="flex gap-3 rounded-2xl border border-green-300 bg-green-50 p-4 dark:border-green-800 dark:bg-green-950/40"><CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-green-700" /><span>{p.scenario.a}</span></p>
                  : <button type="button" onClick={() => setShowAnswer(true)} className="rounded-full border border-border px-4 py-2 text-sm font-medium hover:border-accent">Show the answer</button>}
              </div>
            </section>
          )}

          {i === quizStep && (
            <section className="space-y-6" data-testid="quiz">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-accent">Quiz · pass mark {p.passMark}%</p>
                <h2 className="text-2xl">Check your understanding</h2>
                <p className="mt-1 text-sm text-muted">{quiz.length} questions. Pick one answer for each.</p>
              </div>
              {quiz.map((q, n) => {
                const r = review.get(q.id);
                return (
                  <fieldset key={q.id} className="space-y-2">
                    <legend className="mb-2 flex gap-2 font-semibold"><CircleHelp aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-accent" />{n + 1}. {q.q}</legend>
                    <div className="grid gap-2" role="radiogroup" aria-label={q.q}>
                      {q.options.map((o, k) => {
                        const on = answers[q.id] === k;
                        return (
                          <button key={o} type="button" role="radio" aria-checked={on} disabled={marked} onClick={() => setAnswers({ ...answers, [q.id]: k })}
                            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${on ? (r ? (r.correct ? "border-green-500 bg-green-50 dark:bg-green-950/40" : "border-red-400 bg-red-50 dark:bg-red-950/40") : "border-accent bg-brand/10") : "border-border hover:border-accent"} disabled:cursor-default`}>
                            <span aria-hidden className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${on ? "border-accent bg-accent text-white" : "border-border"}`}>{String.fromCharCode(65 + k)}</span>
                            {o}
                          </button>
                        );
                      })}
                    </div>
                    {r && (r.correct
                      ? <p className="flex gap-2 text-sm text-green-800 dark:text-green-300"><CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Correct.</strong> {r.why}</span></p>
                      : <p className="flex gap-2 text-sm text-red-800 dark:text-red-300"><XCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Not quite.</strong> {r.why}</span></p>)}
                  </fieldset>
                );
              })}

              <div className="space-y-3 rounded-2xl border border-border bg-surface p-5">
                <p className="text-sm">“{p.attestation}”</p>
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" /> <span>I, {p.userName}, confirm the statement above</span></label>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" disabled={busy || marked || quiz.some((q) => answers[q.id] === undefined) || !agreed}
                    onClick={() => start(async () => setResult(await p.complete(Object.fromEntries(quiz.map((q) => [q.id, answers[q.id]])), agreed)))}
                    className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">{busy ? "Checking…" : "Submit and confirm"}</button>
                  {marked && <button type="button" onClick={() => { setAttempt(attempt + 1); setAnswers({}); setResult(null); }} className="rounded-full border border-border bg-background px-5 py-2 text-sm font-semibold hover:border-accent">Try again with new questions</button>}
                </div>
                {marked && <p role="alert" className="text-sm text-red-800 dark:text-red-300">You scored {result!.score}%. You need {p.passMark}%. Read the explanations above, then try again.</p>}
                {result?.error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{result.error}</p>}
              </div>
            </section>
          )}
        </div>

        <footer className="flex items-center justify-between border-t border-border px-5 py-3">
          <button type="button" disabled={i === 0} onClick={() => go(i - 1)} className="inline-flex items-center gap-1 rounded-full border border-border px-4 py-2 text-sm font-medium hover:border-accent disabled:invisible">
            <ChevronLeft aria-hidden className="h-4 w-4" />Back
          </button>
          <button type="button" disabled={i === total - 1} onClick={() => go(i + 1)} className="inline-flex items-center gap-1 rounded-full bg-navy px-5 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:invisible dark:bg-brand dark:text-brand-ink">
            Next<ChevronRight aria-hidden className="h-4 w-4" />
          </button>
        </footer>
      </div>
    </div>
  );
}
