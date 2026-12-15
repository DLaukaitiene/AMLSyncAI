"use client";

import { useRef, useState } from "react";
import { FileText, Paperclip, X } from "lucide-react";

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/**
 * Add files by clicking or dragging them in; each chosen file is listed with a remove
 * button. The real (hidden) input holds the files (DataTransfer), so the form posts them.
 */
export function FilePicker({ name, accept, label = "Add files", max, maxBytes, hint }: { name: string; accept?: string; label?: string; max?: number; maxBytes?: number; hint?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);

  const sync = (next: File[]) => {
    const dt = new DataTransfer();
    for (const f of next) dt.items.add(f);
    if (ref.current) ref.current.files = dt.files;
    setFiles(next);
  };
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    const merged = [...files, ...picked.filter((p) => !files.some((f) => f.name === p.name && f.size === p.size))];
    sync(max ? merged.slice(0, max) : merged);
  };
  const total = files.reduce((n, f) => n + f.size, 0);
  const full = !!max && files.length >= max;
  const tooBig = !!maxBytes && total > maxBytes;

  return (
    <div className="space-y-2">
      <input ref={ref} type="file" name={name} multiple accept={accept} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => add(e.target.files)} />
      {!full && (
        <button
          type="button"
          onClick={() => ref.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
          className={`flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-4 text-sm transition ${over ? "border-accent bg-accent/10" : "border-border hover:border-accent hover:bg-accent/5"}`}
          data-testid="add-files"
        >
          <Paperclip aria-hidden className="h-4 w-4 text-accent" />
          <span><span className="font-semibold text-accent">{label}</span> <span className="text-muted">or drag them here</span></span>
        </button>
      )}
      {hint && <p className="text-xs text-muted">{hint}</p>}
      {files.length > 0 && (
        <ul className="space-y-1.5 text-sm" data-testid="chosen-files">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2">
              <FileText aria-hidden className="h-4 w-4 shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="shrink-0 text-xs text-muted">{kb(f.size)}</span>
              <button type="button" onClick={() => sync(files.filter((_, k) => k !== i))} className="shrink-0 rounded-full p-1 text-muted hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950 dark:hover:text-red-300" aria-label={`Remove ${f.name}`}>
                <X aria-hidden className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {tooBig && <p className="text-xs text-red-700 dark:text-red-300" role="alert">Together these are {kb(total)}: the limit is {kb(maxBytes!)}. Remove a file or attach a smaller scan.</p>}
    </div>
  );
}
