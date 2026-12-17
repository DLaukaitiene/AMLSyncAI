"use client";

import { ErrorScreen } from "@/components/error-screen";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="px-4 py-16"><ErrorScreen error={error} reset={reset} inApp={false} /></main>;
}
