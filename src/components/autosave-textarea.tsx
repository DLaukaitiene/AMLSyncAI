"use client";

/** A textarea inside an ActionForm that saves itself when the person clicks away (no Save button). */
export function AutosaveTextarea(props: { name: string; rows?: number; defaultValue?: string; "aria-label"?: string; className?: string }) {
  return <textarea {...props} onBlur={(e) => { if (e.currentTarget.value !== (props.defaultValue ?? "")) e.currentTarget.form?.requestSubmit(); }} />;
}
