"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { drawQuiz } from "@/lib/training/catalog";

type Q = { id: string; q: string; options: string[] };

export function Player(p: {
  title: string; lengthMin: number; sections: { title: string; body: string }[]; scenario: { q: string; a: string }; pool: Q[];
  startSection: number; done: boolean; userName: string; passMark: number; attestation: string; seed: number;
  saveProgress: (section: number) => Promise<void>; complete: (answers: Record<string, number>, name: string) => Promise<{ passed: boolean; score: number; error?: string; completionId?: string }>;
}) {
  const total = p.sections.length + 2; // sections + scenario + quiz
  const [i, setI] = useState(Math.min(p.startSection, total - 1));
  const [showAnswer, setShowAnswer] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const quiz = drawQuiz(p.pool as unknown as { id: string; q: string; options: string[]; answer: number }[], p.seed + attempt) as Q[];
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ passed: boolean; score: number; error?: string; completionId?: string } | null>(null);
  const [name, setName] = useState("");
  const [busy, start] = useTransition();
  const go = (n: number) => { setI(n); start(() => p.saveProgress(n)); };

  if (p.done) return <div className="max-w-2xl space-y-3"><h1 className="text-2xl">{p.title}</h1><p>You&apos;ve completed this module. <Link href="/app/firm/training" className="text-accent underline">Back to My Training</Link></p></div>;
  if (result?.completionId) return (
    <div className="max-w-2xl space-y-3" data-testid="training-done">
      <h1 className="text-2xl">Well done ✓</h1>
      <p>You passed with {result.score}% and signed the attestation.</p>
      <p className="flex gap-3"><a href={`/api/docs/training-certificate/${result.completionId}`} className="rounded-full bg-brand px-4 py-1.5 font-semibold text-brand-ink">Download certificate</a><Link href="/app/firm/training" className="rounded-full border border-border px-4 py-1.5">Back to My Training</Link></p>
    </div>
  );
  return (
    <div className="max-w-2xl space-y-5">
      <div className="space-y-2">
        <Link href="/app/firm/training" className="text-sm text-accent underline">← My Training</Link>
        <h1 className="text-2xl">{p.title}</h1>
        <div className="h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={i + 1} aria-label="Progress"><div className="h-full rounded-full bg-accent" style={{ width: `${((i + 1) / total) * 100}%` }} /></div>
        <p className="text-xs text-muted">Part {i + 1} of {total} · about {p.lengthMin} minutes in total · your progress is saved</p>
      </div>

      {i < p.sections.length && (
        <section className="space-y-3 rounded-2xl border border-border p-5">
          <h2 className="text-lg font-semibold">{p.sections[i].title}</h2>
          <p className="whitespace-pre-line">{p.sections[i].body}</p>
        </section>
      )}
      {i === p.sections.length && (
        <section className="space-y-3 rounded-2xl border border-border p-5">
          <h2 className="text-lg font-semibold">What would you do?</h2>
          <p>{p.scenario.q}</p>
          {showAnswer ? <p className="rounded-xl bg-surface p-3">{p.scenario.a}</p> : <button type="button" onClick={() => setShowAnswer(true)} className="rounded-full border border-border px-4 py-1.5 text-sm">Show the answer</button>}
        </section>
      )}
      {i === p.sections.length + 1 && (
        <section className="space-y-4 rounded-2xl border border-border p-5" data-testid="quiz">
          <h2 className="text-lg font-semibold">Quiz · pass mark {p.passMark}%</h2>
          {quiz.map((q, n) => (
            <fieldset key={q.id} className="space-y-2">
              <legend className="font-medium">{n + 1}. {q.q}</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup">
                {q.options.map((o, k) => <button key={o} type="button" role="radio" aria-checked={answers[q.id] === k} onClick={() => setAnswers({ ...answers, [q.id]: k })} className={`rounded-full border px-3 py-1.5 text-sm ${answers[q.id] === k ? "border-accent bg-accent text-white" : "border-border hover:border-accent"}`}>{o}</button>)}
              </div>
            </fieldset>
          ))}
          {result && !result.passed && !result.error && <p role="alert" className="rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">You scored {result.score}%. You need {p.passMark}%. <button type="button" className="underline" onClick={() => { setAttempt(attempt + 1); setAnswers({}); setResult(null); }}>Try again</button> with new questions.</p>}
          <label className="block space-y-1 text-sm"><span className="font-medium">Sign: type your full name ({p.userName})</span><input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded border border-border bg-transparent px-3 py-2" aria-label="Your full name" /></label>
          <p className="text-sm">“{p.attestation}”</p>
          {result?.error && <p role="alert" className="text-sm text-red-700">{result.error}</p>}
          <button type="button" disabled={busy || quiz.some((q) => answers[q.id] === undefined) || !name.trim()} onClick={() => start(async () => setResult(await p.complete(Object.fromEntries(quiz.map((q) => [q.id, answers[q.id]])), name)))} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-brand-ink disabled:opacity-50">{busy ? "Checking…" : "Submit and sign"}</button>
        </section>
      )}
      <div className="flex justify-between">
        <button type="button" disabled={i === 0} onClick={() => go(i - 1)} className="rounded-full border border-border px-4 py-1.5 text-sm disabled:opacity-40">Back</button>
        {i < total - 1 && <button type="button" onClick={() => go(i + 1)} className="rounded-full bg-brand px-5 py-1.5 text-sm font-semibold text-brand-ink">Next</button>}
      </div>
    </div>
  );
}
