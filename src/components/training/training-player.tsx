"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, CircleHelp, Clock, GraduationCap, ListChecks, XCircle } from "lucide-react";
import { ActionForm, Submit, type FormAction } from "@/components/form";
import { Chip } from "@/components/chips";
import type { Lesson, QuizQuestion } from "@/lib/training/built-in";
import { LessonBlockView } from "./lesson-blocks";

export interface PlayerModule { title: string; summary?: string; minutes: number; lessons: Lesson[]; quiz: QuizQuestion[] }

type Progress = { step: number; seen: number[]; tried: Record<number, number[]>; solved: number[] };
const EMPTY: Progress = { step: 0, seen: [0], tried: {}, solved: [] };

/**
 * One training module: lessons one at a time, then a short knowledge check.
 * Progress is kept in the browser so people can stop and continue later.
 * Back/Next stay in the same place on every step.
 */
export function TrainingPlayer({
  id, module: m, dueOn, completedOn, overdue, completeAction,
}: { id: string; module: PlayerModule; dueOn: string; completedOn: string | null; overdue: boolean; completeAction?: FormAction }) {
  const storeKey = `amlsync.training.${id}`;
  const [open, setOpen] = useState(false);
  const [p, setP] = useState<Progress>(EMPTY);
  const hasQuiz = m.quiz.length > 0;
  const steps = m.lessons.length + (hasQuiz ? 1 : 0);
  const checkStep = hasQuiz ? m.lessons.length : -1;
  const done = !!completedOn;

  useEffect(() => {
    try { const saved = localStorage.getItem(storeKey); if (saved) setP({ ...EMPTY, ...JSON.parse(saved) }); } catch { /* ignore */ }
  }, [storeKey]);
  useEffect(() => {
    try { if (p !== EMPTY) localStorage.setItem(storeKey, JSON.stringify(p)); } catch { /* ignore */ }
  }, [p, storeKey]);

  const go = (step: number) => {
    setP((x) => ({ ...x, step, seen: x.seen.includes(step) ? x.seen : [...x.seen, step] }));
    document.getElementById(`player-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const answer = (qi: number, oi: number) => setP((x) => {
    if (x.solved.includes(qi)) return x;
    const tried = { ...x.tried, [qi]: [...(x.tried[qi] ?? []), oi] };
    return { ...x, tried, solved: m.quiz[qi].answer === oi ? [...x.solved, qi] : x.solved };
  });

  const passed = !hasQuiz || p.solved.length === m.quiz.length;
  const lessonsSeen = p.seen.filter((s) => s < m.lessons.length).length;
  const pct = done ? 100 : Math.round(((lessonsSeen + (hasQuiz ? p.solved.length / m.quiz.length : 0)) / steps) * 100);
  const started = pct > 0 && (p.seen.length > 1 || p.solved.length > 0);
  const step = Math.min(p.step, steps - 1);

  return (
    <article id={`player-${id}`} className="scroll-mt-4 overflow-hidden rounded-2xl border border-border shadow-[var(--shadow-card)]" data-testid="training-module">
      <header className="flex flex-wrap items-start gap-4 p-5">
        <span className={`inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${done ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200" : "bg-brand/15 text-accent"}`}>
          {done ? <CheckCircle2 aria-hidden className="h-6 w-6" /> : <GraduationCap aria-hidden className="h-6 w-6" />}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-lg">{m.title}</h3>
          {m.summary && <p className="text-sm text-muted">{m.summary}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1"><Clock aria-hidden className="h-3.5 w-3.5" />{m.minutes} min</span>
            <span aria-hidden>·</span>
            <span>{m.lessons.length} {m.lessons.length === 1 ? "lesson" : "lessons"}{hasQuiz ? ` + ${m.quiz.length} questions` : ""}</span>
            <span aria-hidden>·</span>
            {done ? <Chip tone="green">Completed {completedOn}</Chip> : overdue ? <Chip tone="red">Overdue · due {dueOn}</Chip> : <Chip tone="blue">Due {dueOn}</Chip>}
          </div>
          {!done && (
            <div className="flex items-center gap-3 pt-2">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${pct}%` }} />
              </div>
              <span className="w-10 text-right text-xs font-semibold tabular-nums">{pct}%</span>
            </div>
          )}
        </div>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={`player-body-${id}`}
          className={`w-28 shrink-0 rounded-full px-4 py-2 text-sm font-semibold font-[family-name:var(--font-heading)] transition ${open || done ? "border border-border bg-background hover:border-accent" : "bg-brand text-brand-ink hover:brightness-105"}`}>
          {open ? "Close" : done ? "Review" : started ? "Continue" : "Start"}
        </button>
      </header>

      {open && (
        <div id={`player-body-${id}`} className="border-t border-border">
          <nav aria-label="Lessons" className="overflow-x-auto border-b border-border bg-surface px-3 py-2">
            <ol className="flex gap-1.5">
              {Array.from({ length: steps }, (_, i) => {
                const isCheck = i === checkStep;
                const label = isCheck ? "Knowledge check" : m.lessons[i].title;
                const ok = isCheck ? passed : p.seen.includes(i) && i !== step;
                return (
                  <li key={i}>
                    <button type="button" onClick={() => go(i)} aria-current={i === step ? "step" : undefined}
                      className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition ${i === step ? "bg-navy text-white dark:bg-brand dark:text-brand-ink" : "text-muted hover:bg-background hover:text-foreground"}`}>
                      {ok ? <CheckCircle2 aria-hidden className="h-3.5 w-3.5 text-green-600" /> : isCheck ? <ListChecks aria-hidden className="h-3.5 w-3.5" /> : <span className="tabular-nums">{i + 1}.</span>}
                      {label}
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <div className="space-y-6 p-5 sm:p-7">
            {step !== checkStep ? (
              <>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-accent">Lesson {step + 1} of {m.lessons.length}</p>
                  <h4 className="text-xl">{m.lessons[step].title}</h4>
                </div>
                {m.lessons[step].blocks.map((b, i) => <LessonBlockView key={i} block={b} />)}
              </>
            ) : (
              <Quiz quiz={m.quiz} p={p} onAnswer={answer} />
            )}

            {!done && completeAction && step === steps - 1 && (
              <ActionForm action={completeAction} className="space-y-3 rounded-2xl border border-border bg-surface p-5">
                <p className="font-semibold">Finish this training</p>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="attest" disabled={!passed} /> I completed this training and understood it</label>
                <Submit disabled={!passed}>Complete</Submit>
                <p className="text-xs text-muted">{passed ? "Your completion is recorded with today's date and your name." : `Answer all ${m.quiz.length} questions correctly to finish (${p.solved.length} of ${m.quiz.length} done).`}</p>
              </ActionForm>
            )}
            {done && step === steps - 1 && <p className="flex items-center gap-2 rounded-2xl border border-green-300 bg-green-50 p-4 text-sm dark:border-green-800 dark:bg-green-950/40"><CheckCircle2 aria-hidden className="h-5 w-5 text-green-700" />You completed this training on {completedOn}.</p>}
          </div>

          <footer className="flex items-center justify-between border-t border-border px-5 py-3">
            <button type="button" onClick={() => go(step - 1)} disabled={step === 0}
              className="inline-flex items-center gap-1 rounded-full border border-border px-4 py-2 text-sm font-medium hover:border-accent disabled:invisible">
              <ChevronLeft aria-hidden className="h-4 w-4" />Back
            </button>
            <span className="text-xs text-muted tabular-nums">{step + 1} / {steps}</span>
            <button type="button" onClick={() => go(step + 1)} disabled={step === steps - 1}
              className="inline-flex items-center gap-1 rounded-full bg-navy px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:invisible dark:bg-brand dark:text-brand-ink">
              {step + 1 === checkStep ? "Knowledge check" : "Next"}<ChevronRight aria-hidden className="h-4 w-4" />
            </button>
          </footer>
        </div>
      )}
    </article>
  );
}

function Quiz({ quiz, p, onAnswer }: { quiz: QuizQuestion[]; p: Progress; onAnswer: (qi: number, oi: number) => void }) {
  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Knowledge check</p>
        <h4 className="text-xl">Check your understanding</h4>
        <p className="mt-1 text-sm text-muted">Pick an answer. If it isn&apos;t right, read the hint and try again.</p>
      </div>
      {quiz.map((q, qi) => {
        const tried = p.tried[qi] ?? [];
        const solved = p.solved.includes(qi);
        const lastWrong = !solved && tried.length > 0;
        return (
          <fieldset key={qi} className="space-y-2" data-testid="quiz-question">
            <legend className="mb-2 flex gap-2 font-semibold"><CircleHelp aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-accent" />{qi + 1}. {q.q}</legend>
            <div className="grid gap-2">
              {q.options.map((o, oi) => {
                const picked = tried.includes(oi);
                const right = picked && oi === q.answer;
                const wrong = picked && oi !== q.answer;
                return (
                  <button key={oi} type="button" onClick={() => onAnswer(qi, oi)} disabled={solved || wrong} aria-pressed={picked}
                    className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${right ? "border-green-400 bg-green-50 dark:border-green-700 dark:bg-green-950/40" : wrong ? "border-red-300 bg-red-50 text-muted line-through dark:border-red-800 dark:bg-red-950/40" : "border-border hover:border-accent disabled:opacity-60"}`}>
                    <span aria-hidden className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${right ? "border-green-600 bg-green-600 text-white" : wrong ? "border-red-500 text-red-600" : "border-border"}`}>
                      {right ? "✓" : wrong ? "✕" : String.fromCharCode(65 + oi)}
                    </span>
                    {o}
                  </button>
                );
              })}
            </div>
            <div aria-live="polite">
              {solved && <p className="flex gap-2 text-sm text-green-800 dark:text-green-300"><CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Correct.</strong> {q.why}</span></p>}
              {lastWrong && <p className="flex gap-2 text-sm text-red-800 dark:text-red-300"><XCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Not quite.</strong> Think about the lessons and try another answer.</span></p>}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
