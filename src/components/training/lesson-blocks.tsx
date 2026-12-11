import {
  AlertTriangle, Archive, Ban, Banknote, Briefcase, Building2, Car, Check, Clock, Eye, FileText, Gem, Globe, Hand, Home, Landmark,
  Lightbulb, Lock, MessageSquare, Receipt, Scale, Search, Shield, Ship, Shuffle, Split, UserCheck, Users, X, BookOpen, ArrowRight,
  type LucideIcon,
} from "lucide-react";
import type { LessonBlock, LessonIcon, Tone } from "@/lib/training/blocks";

const ICONS: Record<LessonIcon, LucideIcon> = {
  cash: Banknote, globe: Globe, users: Users, building: Building2, file: FileText, clock: Clock, shuffle: Shuffle, landmark: Landmark,
  scale: Scale, alert: AlertTriangle, "user-check": UserCheck, search: Search, eye: Eye, lock: Lock, archive: Archive, home: Home,
  car: Car, gem: Gem, briefcase: Briefcase, receipt: Receipt, ship: Ship, hand: Hand, split: Split, ban: Ban, message: MessageSquare, shield: Shield,
};

const TONE: Record<Tone, { box: string; dot: string; bar: string }> = {
  green: { box: "border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/40", dot: "bg-green-600", bar: "bg-green-500" },
  amber: { box: "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40", dot: "bg-amber-500", bar: "bg-amber-500" },
  red: { box: "border-red-300 bg-red-50 dark:border-red-800 dark:bg-red-950/40", dot: "bg-red-600", bar: "bg-red-600" },
  blue: { box: "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/40", dot: "bg-sky-600", bar: "bg-sky-500" },
};

function IconBadge({ icon, className = "" }: { icon?: LessonIcon; className?: string }) {
  const Icon = icon ? ICONS[icon] : null;
  if (!Icon) return null;
  return <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-accent ${className}`}><Icon aria-hidden className="h-5 w-5" /></span>;
}

function BlockTitle({ children }: { children?: React.ReactNode }) {
  return children ? <h4 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{children}</h4> : null;
}

export function LessonBlockView({ block: b }: { block: LessonBlock }) {
  switch (b.type) {
    case "text":
      return <p className="leading-relaxed">{b.body}</p>;

    case "list":
      return (
        <div>
          <BlockTitle>{b.title}</BlockTitle>
          <ul className="space-y-2">
            {b.items.map((i) => <li key={i} className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-accent" /><span>{i}</span></li>)}
          </ul>
        </div>
      );

    case "flow":
      return (
        <div>
          <BlockTitle>{b.title}</BlockTitle>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {b.steps.map((s, i) => (
              <li key={s.title} className="relative flex gap-3 rounded-2xl border border-border bg-surface p-4">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-bold text-white dark:bg-brand dark:text-brand-ink">{i + 1}</span>
                <div className="min-w-0 space-y-1">
                  <p className="flex items-center gap-2 font-semibold">{s.title}</p>
                  <p className="text-sm text-muted">{s.text}</p>
                  {s.who && <p className="text-xs font-semibold text-accent">{s.who}</p>}
                </div>
                {i < b.steps.length - 1 && (i + 1) % 3 !== 0 && <ArrowRight aria-hidden className="absolute -right-3 top-1/2 hidden h-5 w-5 -translate-y-1/2 rounded-full bg-background text-accent lg:block" />}
              </li>
            ))}
          </ol>
        </div>
      );

    case "cards":
      return (
        <div>
          <BlockTitle>{b.title}</BlockTitle>
          <ul className="grid gap-3 sm:grid-cols-2">
            {b.items.map((c) => (
              <li key={c.title} className="flex gap-3 rounded-2xl border border-border p-4">
                <IconBadge icon={c.icon} />
                <div className="space-y-1"><p className="font-semibold">{c.title}</p><p className="text-sm text-muted">{c.text}</p></div>
              </li>
            ))}
          </ul>
        </div>
      );

    case "dodont":
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={`rounded-2xl border p-4 ${TONE.green.box}`}>
            <p className="mb-2 flex items-center gap-2 font-semibold"><Check aria-hidden className="h-5 w-5 text-green-700 dark:text-green-300" />Do</p>
            <ul className="space-y-1.5 text-sm">{b.do.map((i) => <li key={i}>• {i}</li>)}</ul>
          </div>
          <div className={`rounded-2xl border p-4 ${TONE.red.box}`}>
            <p className="mb-2 flex items-center gap-2 font-semibold"><X aria-hidden className="h-5 w-5 text-red-700 dark:text-red-300" />Don&apos;t</p>
            <ul className="space-y-1.5 text-sm">{b.dont.map((i) => <li key={i}>• {i}</li>)}</ul>
          </div>
        </div>
      );

    case "scale": {
      const pct = (v: number) => `${Math.min(100, (v / b.max) * 100)}%`;
      const fmt = (v: number) => `${b.unit}${v.toLocaleString("en")}`;
      return (
        <figure>
          <BlockTitle>{b.title}</BlockTitle>
          <div className="px-1 pb-2 pt-1">
            <div aria-hidden className="relative h-4 overflow-hidden rounded-full bg-green-200 dark:bg-green-900/60">
              {b.marks.map((m, i) => (
                <div key={m.value} className={`absolute inset-y-0 right-0 ${TONE[m.tone].bar}`} style={{ left: pct(m.value), opacity: i === b.marks.length - 1 ? 1 : 0.8 }} />
              ))}
            </div>
            <div aria-hidden className="relative mt-1 h-5 text-xs text-muted">
              <span className="absolute left-0">{fmt(0)}</span>
              {b.marks.map((m) => <span key={m.value} className="absolute -translate-x-1/2 font-semibold text-foreground" style={{ left: pct(m.value) }}>{fmt(m.value)}</span>)}
            </div>
          </div>
          <figcaption>
            <ul className="mt-2 space-y-1.5 text-sm">
              <li className="flex items-center gap-2"><span aria-hidden className="h-3 w-3 rounded-full bg-green-400" />Below {fmt(b.marks[0]?.value ?? b.max)}: normal checks</li>
              {b.marks.map((m) => <li key={m.value} className="flex items-center gap-2"><span aria-hidden className={`h-3 w-3 rounded-full ${TONE[m.tone].dot}`} /><strong>{fmt(m.value)} or more:</strong> {m.label}</li>)}
            </ul>
          </figcaption>
        </figure>
      );
    }

    case "bars":
      return (
        <figure>
          <BlockTitle>{b.title}</BlockTitle>
          <ul className="space-y-3">
            {b.items.map((it) => {
              const over = it.value >= b.threshold;
              return (
                <li key={it.label} className="grid items-center gap-x-3 gap-y-1 sm:grid-cols-[10rem_1fr]">
                  <span className="text-sm font-medium">{it.label}</span>
                  <div>
                    <div className="relative h-6 rounded-lg bg-surface">
                      <div className={`flex h-6 min-w-[2.75rem] items-center rounded-lg pl-2 text-xs font-bold ${over ? "bg-brand text-brand-ink" : "bg-slate-300 text-slate-800 dark:bg-slate-700 dark:text-slate-100"}`} style={{ width: `${it.value}%` }}>{it.value}%</div>
                      <div aria-hidden className="absolute -inset-y-1 w-0.5 bg-orange" style={{ left: `${b.threshold}%` }} />
                    </div>
                    {it.note && <p className={`mt-1 text-xs ${over ? "font-semibold text-foreground" : "text-muted"}`}>{it.note}</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          <figcaption className="mt-3 flex items-center gap-2 text-xs text-muted"><span aria-hidden className="inline-block h-3 w-0.5 bg-orange" />Line = {b.thresholdLabel}</figcaption>
        </figure>
      );

    case "levels":
      return (
        <div>
          <BlockTitle>{b.title}</BlockTitle>
          <div className="grid gap-3 sm:grid-cols-3">
            {b.items.map((l) => (
              <div key={l.label} className={`rounded-2xl border p-4 ${TONE[l.tone].box}`}>
                <p className="mb-1 flex items-center gap-2 font-semibold"><span aria-hidden className={`h-2.5 w-2.5 rounded-full ${TONE[l.tone].dot}`} />{l.label}</p>
                <p className="text-sm">{l.text}</p>
              </div>
            ))}
          </div>
        </div>
      );

    case "timeline":
      return (
        <div>
          <BlockTitle>{b.title}</BlockTitle>
          <ol className="relative space-y-4 border-l-2 border-border pl-6">
            {b.items.map((t) => (
              <li key={t.when} className="relative">
                <span aria-hidden className="absolute -left-[31px] top-1 h-3.5 w-3.5 rounded-full border-2 border-background bg-accent" />
                <p className="font-semibold">{t.when}</p>
                <p className="text-sm text-muted">{t.text}</p>
              </li>
            ))}
          </ol>
        </div>
      );

    case "example":
      return (
        <aside className="rounded-2xl border border-border bg-surface p-5">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-accent"><BookOpen aria-hidden className="h-4 w-4" />Example: {b.title}</p>
          <p className="leading-relaxed">{b.body}</p>
          {b.lesson && <p className="mt-3 border-t border-border pt-3 text-sm"><strong>What it tells us: </strong>{b.lesson}</p>}
        </aside>
      );

    case "terms":
      return (
        <div>
          <BlockTitle>Words to know</BlockTitle>
          <dl className="divide-y divide-border rounded-2xl border border-border">
            {b.items.map((t) => (
              <div key={t.term} className="grid gap-1 px-4 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
                <dt className="font-semibold">{t.term}</dt>
                <dd className="text-sm text-muted">{t.meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      );

    case "key":
      return (
        <div className="flex gap-3 rounded-2xl bg-navy p-5 text-white">
          <Lightbulb aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
          <p><span className="font-semibold text-brand">Remember: </span>{b.body}</p>
        </div>
      );
  }
}
