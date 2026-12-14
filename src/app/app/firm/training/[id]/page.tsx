import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { trainingContext } from "@/lib/server/training";
import { ATTESTATION, PASS_MARK, moduleByKey } from "@/lib/training/catalog";
import { Player } from "./player";
import { completeModuleAction, saveProgressAction } from "../actions";

/** Training player: illustrated lessons, a scenario, the quiz, then the signed attestation. Resumes where you left off; completed modules can be read again. */
export default async function TrainingPlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireUser();
  const d = await withTenant(s.firm.id, async (tx) => {
    const a = await tx.trainingAssignment.findUnique({ where: { id } });
    if (!a || a.userId !== s.user.id || !a.moduleKey) return null;
    return { a, ctx: await trainingContext(tx, s.firm.id) };
  });
  if (!d) notFound();
  const m = moduleByKey(d.a.moduleKey!);
  if (!m) notFound();
  const pool = m.quiz(d.ctx).map(({ id: qid, q, options }) => ({ id: qid, q, options })); // answers stay on the server
  return (
    <Player
      title={m.title} summary={m.summary} lengthMin={m.lengthMin} sections={m.sections(d.ctx)} scenario={m.scenario(d.ctx)} pool={pool} ask={m.ask}
      startSection={((d.a.progress ?? {}) as { section?: number }).section ?? 0} done={!!d.a.completedAt} userName={s.user.name}
      passMark={PASS_MARK} attestation={ATTESTATION} seed={[...id].reduce((x, ch) => x + ch.charCodeAt(0), 0)}
      saveProgress={saveProgressAction.bind(null, id)} complete={completeModuleAction.bind(null, id)}
    />
  );
}
