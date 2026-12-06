import { redirect } from "next/navigation";

/** Risk Ratings merged into All Clients, which has the same risk filter [6 Dec 2026]. */
export default async function RiskRatingsPage({ searchParams }: { searchParams: Promise<{ risk?: string }> }) {
  const { risk } = await searchParams;
  redirect(risk && ["HIGH", "MEDIUM", "LOW"].includes(risk) ? `/app/clients?risk=${risk}` : "/app/clients");
}
