"use client";

import { ErrorScreen } from "@/components/error-screen";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="py-10"><ErrorScreen error={error} reset={reset} inApp /></div>;
}
