import Link from "next/link";
import { CheckCircle2, ChevronDown, Plus, ShieldAlert, XCircle } from "lucide-react";
import { ACTION_SUMMARY } from "@/components/action-summary";
import { toIsoDate } from "@/lib/rules/dates";
import { RISK_FLAGS } from "@/lib/cdd/risk-flags";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/server/session";
import { withTenant } from "@/lib/server/db";
import { loadClientFile } from "@/lib/server/cdd";
import { openCddItems } from "@/lib/rules/gates";
import { EDD_CHECKLIST } from "@/lib/rules/risk-scoring";
import { can } from "@/lib/auth/permissions";
import { ActionForm, Field, Submit } from "@/components/form";
import { ActionButton } from "@/components/action-button";
import { PartyFields } from "@/components/party-fields";
import {
  acceptAction, addOwnerAction, decideMatchAction, eddChecklistAction, endAction, recordExtractAction, recordVerificationAction, representativeCheckAction, startChecksAction,
  deleteClientByMistakeAction, removeLinkAction, reopenAction, rescreenAction, riskOverrideAction, saveSmoAction, seniorApprovalAction, updatePurposeAction,
  revokePortalLinkAction, sendPortalLinkAction, staffUploadAction, openDiscrepancyAction, markRefreshedAction,
  diditIdvAction, diditRefreshAction, diditScreenAction,
  kybAddPersonAction, kybAddAllAction, aiOwnershipDraftAction, useClientValueAction,
  setScopeAction,
  declareLookThroughAction,
  reopenLookThroughAction,
  kybRefreshAction,
} from "../actions";
import { raiseSuspicionAction } from "../../cases/actions";
import { RaiseSuspicion } from "@/components/raise-suspicion";
import { DOCUMENT_KINDS } from "@/lib/server/storage";
import { EU_CORE } from "@/lib/rules/eu-core";
import { diditEnabled } from "@/lib/server/didit";
import { aiForFirm } from "@/lib/server/ai";
import { normalizeFlags } from "@/lib/monitoring/rules";
import { SHARE_BASES } from "@/lib/server/sharing";
import { shareClientAction } from "../shared/actions";
import { formatEur } from "@/lib/didit/map";
import { currentPricesOrNull } from "@/lib/server/prices";
import { KybSearch } from "./kyb-panel";
import { kybSearchStatus, searchLimitMessage } from "@/lib/server/kyb";
import { Chip, RiskChip, StatusChip } from "@/components/chips";
import { SCOPE_REASONS, scopeReasonsFor } from "@/lib/rules/cdd-scope";
import { LOOK_THROUGH_REASONS } from "@/lib/rules/ownership-branches";
import { Help } from "@/components/help";
import { clientDeleteBlocker } from "@/lib/server/mistake-delete";

const STATUS: Record<string, string> = { OPEN: "In progress", COMPLETE: "Accepted", SDD: "Accepted · simplified checks", EDD: "Accepted · enhanced checks", REFUSED: "Refused", TERMINATED: "Terminated" };
const LABELS: Record<string, string> = {
  firstNames: "First names", lastName: "Surname", birthDate: "Date of birth", placeOfBirth: "Place of birth", otherNames: "Other names", nationalities: "Nationalities",
  residenceCountry: "Residence", address: "Address", occupation: "Occupation", email: "Email", phone: "Phone", pepFunction: "Public function",
  pepLeftOfficeOn: "Left office", name: "Legal name", legalForm: "Legal form", registrationNumber: "Registration no.", lei: "LEI",
  registeredOffice: "Registered office address", countryOfCreation: "Registered office country",
  principalPlaceOfBusiness: "Principal place of business address", principalPlaceOfBusinessCountry: "Principal place of business country",
  natureOfBusiness: "Nature of business", riskFlags: "High-risk flags", notes: "Notes", sourceOfFunds: "Source of funds (declared)", sourceOfWealth: "Source of wealth (declared)",
  taxResidence: "Tax residence", actingForWhom: "Acting for", signatoryRole: "Signatory role",
};

const ROLE_TEXT: Record<string, string> = {
  client: "client", "beneficial-owner": "beneficial owner", "intermediate-owner": "owning company", "minority-owner": "shareholder below threshold",
  controller: "controls by other means", "senior-managing-official": "senior managing official", "trust-settlor": "settlor", trustee: "trustee",
  "trust-protector": "protector", "trust-beneficiary": "beneficiary", nominee: "nominee", unknown: "role not known",
};


function Card({ title, children, id, hide, className = "", bare = false }: { title: string; children: React.ReactNode; id?: string; hide?: boolean; className?: string; bare?: boolean }) {
  if (hide) return null;
  if (bare) return <div id={id} className="space-y-3">{children}</div>;
  return (
    <section id={id} className={`space-y-3 rounded-2xl border border-border bg-background p-5 shadow-[var(--shadow)] ${className}`}>
      <h2 className="font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Attach a file right where it's needed (ID copy, register extract, shareholder register) [17 Dec 2026]. */
function AttachFile({ fileId, kind, label }: { fileId: string; kind: string; label: string }) {
  return (
    <ActionForm action={staffUploadAction.bind(null, fileId)} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="kind" value={kind} />
      <Field label={label} name="file">
        <input type="file" name="file" aria-label={label} accept=".pdf,.jpg,.jpeg,.png,.heic,.docx" className="text-sm" />
      </Field>
      <Submit variant="secondary">Upload</Submit>
    </ActionForm>
  );
}

const sel = "w-full rounded border border-border bg-background px-3 py-2 text-sm";
const area = "w-full rounded border border-border bg-transparent px-3 py-2 text-sm";

/** Profile tabs (ClearAML's layout). "Overview" shows the whole file; the others show one part of it. */
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "details", label: "Client details" },
  { id: "compliance", label: "Compliance" },
  { id: "transactions", label: "Transactions" },
] as const;
/** Old tab links (verification, screening, risk, documents, activity) open Compliance [15 Dec 2026]. */
const OLD_TAB: Record<string, string> = { directors: "details", verification: "compliance", screening: "compliance", risk: "compliance", documents: "details", activity: "compliance", matters: "transactions" };
type TabId = (typeof TABS)[number]["id"];
const IN_TAB: Record<string, TabId[]> = {
  // Directors, owners and files live in Client details. Verification link, sharing and scope are pop-ups [17 Dec 2026].
  "client-data": ["details"], end: ["details"], refresh: ["details"], identity: ["compliance"], extract: ["compliance"], files: ["details"], ownership: ["details"],
  screening: ["compliance"], risk: ["compliance"], edd: ["compliance"], approvals: ["compliance"],
};

export default async function ClientFilePage({ params, searchParams }: { params: Promise<{ fileId: string }>; searchParams: Promise<{ tab?: string; decide?: string; mail?: string; dialog?: string; met?: string; step?: string }> }) {
  const { fileId } = await params;
  const sp = await searchParams;
  const wantedTab = sp.tab ? OLD_TAB[sp.tab] ?? sp.tab : undefined;
  const decide = sp.decide === "accept" || sp.decide === "refuse" ? sp.decide : null;
  // Verification link, sharing and scope open as pop-ups from the buttons next to the name [17 Dec 2026].
  // Old "?tab=documents" links open the verification link pop-up over Client details (where the files are).
  const dialog = sp.dialog === "link" || sp.dialog === "share" || sp.dialog === "scope" || sp.dialog === "suspicion" ? sp.dialog : sp.tab === "documents" ? "link" : null;
  const tab: TabId = (TABS.find((t) => t.id === wantedTab)?.id ?? "overview") as TabId;
  // Overview: only what needs doing. Accept / Refuse are buttons next to the name that open a pop-up.
  // Every form lives in its tab [15 Dec 2026].
  const onOverview = new Set<string>();
  // On Compliance these parts open inside "Steps for this client" instead of as boxes below [18 Dec 2026].
  const IN_STEPS = new Set(["identity", "extract", "screening", "risk", "edd"]);
  let stepsOn = false;
  const show = (k: string) => !(stepsOn && IN_STEPS.has(k)) && (tab === "overview" ? onOverview.has(k) : (IN_TAB[k] ?? []).includes(tab));
  const s = await requireUser("client.view");
  const data = await withTenant(s.firm.id, async (tx) => {
    const exists = await tx.cddFile.findUnique({ where: { id: fileId } });
    if (!exists) return null;
    const cf = await loadClientFile(tx, s.firm.id, fileId);
    const lastRisk = await tx.clientRiskAssessment.findFirst({ where: { cddFileId: fileId }, orderBy: { createdAt: "desc" } });
    const approvals = await tx.approval.findMany({ where: { objectId: fileId }, orderBy: { createdAt: "desc" }, include: { user: { select: { name: true } } } });
    const hasCase = (await tx.case.count({ where: { partyIds: { has: cf.party.id } } })) > 0;
    const links = await tx.portalLink.findMany({ where: { cddFileId: fileId }, orderBy: { createdAt: "desc" }, take: 5 });
    const documents = await tx.document.findMany({ where: { partyId: cf.party.id }, orderBy: { uploadedAt: "desc" } });
    const didit = await tx.diditSession.findMany({ where: { partyId: { in: [...cf.tree.parties.keys()] } }, orderBy: { createdAt: "desc" }, take: 20 });
    const riskHistory = await tx.clientRiskAssessment.findMany({ where: { cddFileId: fileId }, orderBy: { createdAt: "desc" }, take: 50 });
    const transactions = await tx.transaction.findMany({ where: { customerId: cf.party.id }, orderBy: { date: "desc" }, take: 100, include: { deal: { select: { id: true, details: true } } } });
    const aiOn = cf.party.kind !== "NATURAL" && (await aiForFirm(tx, s.firm.id));
    const decidedBy = exists.decidedById ? (await tx.user.findUnique({ where: { id: exists.decidedById }, select: { name: true } }))?.name ?? null : null;
    const deleteBlocked = await clientDeleteBlocker(tx, fileId);
    return { cf, lastRisk, approvals, hasCase, links, documents, didit, riskHistory, transactions, aiOn, decidedBy, deleteBlocked };
  });
  if (!data) notFound();
  const kybStatus = data.cf.party.kind !== "NATURAL" && diditEnabled() ? await kybSearchStatus(s.firm.id) : null;
  const pr = diditEnabled() ? await currentPricesOrNull() : null;
  const priceOf = (c: number | undefined) => (c === undefined ? "price updating" : formatEur(c));
  const kybCountryCode = String((data.cf.party.details as { countryOfCreation?: string }).countryOfCreation ?? s.firm.homeState).toUpperCase();
  const { cf, lastRisk, approvals, hasCase, links, documents, didit, riskHistory, transactions, aiOn, decidedBy, deleteBlocked } = data;
  const flaggedTx = transactions.filter((t) => t.monitorStatus === "flagged" || (t.monitorStatus === "pending" && normalizeFlags(t.flags).length > 0)).length;
  const idvSessions = didit.filter((x) => x.kind === "idv" && x.partyId === cf.party.id);
  const kybSessions = didit.filter((x) => x.kind === "kyb" && x.partyId === cf.party.id);
  const mismatches = (cf.party.details as { idCheckMismatches?: string[] }).idCheckMismatches;
  const activeLink = links.find((l) => l.status === "SENT" || l.status === "OPENED");
  const r = s.user.roles;
  const edit = can(r, "client.edit") && cf.file.status === "OPEN";
  const items = openCddItems(cf.state);
  const d = cf.party.details as Record<string, unknown>;
  const decided = cf.file.status !== "OPEN";
  const entityOptions = [...cf.tree.parties.values()].filter((p) => p.kind !== "NATURAL");
  const pending = cf.screening.filter((x) => x.decision === "PENDING");
  // People with a possible or confirmed screening match: their identity check is worth sending even when the register is enough.
  const matchedParties = new Set(cf.screening.filter((x) => x.decision === "PENDING" || x.decision === "TRUE_MATCH").map((x) => x.partyId));
  const decidedHits = cf.screening.filter((x) => x.decision === "TRUE_MATCH" || x.decision === "FALSE_POSITIVE");
  const checklist = new Set((cf.file.eddChecklist as string[] | null) ?? []);
  const smo = cf.file.smoFallback as { officials: { name: string; position: string }[]; stepsTaken: string } | null;
  // Directors from the latest register extract, so senior managing officials needn't be typed again.
  const registerOfficers = (() => {
    const x = cf.extracts.filter((e) => e.source !== "DECLARATION").sort((a, b) => +b.retrievedAt - +a.retrievedAt)[0];
    const people = ((x?.data as { people?: { name: string; entityType?: string; roles?: string[]; designation?: string; active?: boolean }[] } | null)?.people ?? []);
    return people.filter((p) => p.active !== false && p.entityType !== "company" && /officer|director|board|manager/i.test([...(p.roles ?? []), p.designation ?? ""].join(" ")))
      .map((p) => `${p.name}, ${p.designation || "Director"}`).join("\n");
  })();
  const ANCHOR_FOR: Record<string, string> = {
    identity: "identity", identification: "client-data", "beneficial-owners": "ownership", "people-checks": cf.party.kind === "NATURAL" ? "identity" : "checks", purpose: "client-data", risk: "risk",
    unscreened: "screening", screening: "screening", sanctions: "screening", edd: "edd", "senior-approval": "edd", "pep-approval": "edd", discrepancy: "identity",
  };
  // Each part of the file lives in a tab: the to-do box and the tiles link straight to it.
  const TAB_OF: Record<string, string> = { identity: "compliance", "client-data": "details", ownership: "details", checks: "details", screening: "compliance", risk: "compliance", edd: "compliance", files: "details" };
  const STEP_OF: Record<string, string> = { identity: cf.party.kind === "NATURAL" ? "identity" : "register", screening: "screening", risk: "risk", edd: "edd" };
  const goTo = (anchor: string) => {
    const t = TAB_OF[anchor] ?? "details";
    return t === "compliance" && STEP_OF[anchor] ? `/app/clients/${fileId}?tab=compliance&step=${STEP_OF[anchor]}#${anchor}` : `/app/clients/${fileId}?tab=${t}#${anchor}`;
  };
  const BUTTON: Record<string, string> = {
    identity: "Check their ID", "people-checks": "Check the people", "beneficial-owners": "Add the owners", purpose: "Record the purpose", risk: "Assess the risk",
    unscreened: "Open screening", screening: "Decide the matches", edd: "Do the enhanced checks", "senior-approval": "Get approval", "pep-approval": "Get approval",
    discrepancy: "Resolve it", identification: "Add the details",
  };
  const proposed = Object.keys((d.clientProposed as Record<string, string> | undefined) ?? {});
  // A verification link is out: the client gives these themselves, so show one "waiting" card instead of asking the firm to do them.
  const BY_CLIENT = new Set(["identity", "identification", "purpose", "beneficial-owners"]);
  const linkOut = !decided && activeLink && activeLink.expiresAt > new Date() ? activeLink : null;
  const waitingFor = linkOut ? items.filter((i) => BY_CLIENT.has(i.id)) : [];
  // One-off client under the limit: no checks until a deal reaches it [17 Dec 2026].
  const belowLimit = !decided && !!d.oneOffBelowLimit;
  // Risk went up to high after the client was accepted: the extra checks are due now, not at onboarding.
  const eddOpen = cf.risk.eddRequired && (checklist.size < EDD_CHECKLIST.length || !cf.approvals.edd);
  const riskRaised = (cf.file.status === "COMPLETE" || cf.file.status === "SDD") && eddOpen;
  const todo: { id: string; text: string; href?: string; button?: string; urgent?: boolean; waiting?: boolean }[] = decided || belowLimit ? [] : [
    ...(linkOut && waitingFor.length ? [{
      id: "waiting-link", waiting: true, href: `/app/clients/${fileId}?dialog=link`, button: "See the link",
      text: `Waiting for the client. A verification link was sent${linkOut.sentTo ? ` to ${linkOut.sentTo}` : ""} on ${toIsoDate(linkOut.createdAt)}${linkOut.status === "OPENED" ? " and opened" : ""}. They will ${[waitingFor.some((i) => i.id === "identity" || i.id === "identification") && "verify their identity", waitingFor.some((i) => i.id === "purpose") && "give the purpose of the relationship", waitingFor.some((i) => i.id === "beneficial-owners") && "list the owners"].filter(Boolean).join(", ")}. The link expires on ${toIsoDate(linkOut.expiresAt)}.`,
    }] : []),
    ...(d.declaredSanctions ? [{ id: "declared-sanctions", text: "The client declared a link to sanctions. Check it before going further.", href: goTo("client-data"), button: "See what they said", urgent: true }] : []),
    ...(proposed.length ? [{ id: "client-proposed", text: `The client gave ${proposed.length === 1 ? "a different value" : `${proposed.length} different values`} in the verification link. Choose which to keep.`, href: goTo("client-data"), button: "Choose" }] : []),
    // Identity is never a to-do on the Overview: it is done when the client is added or through the verification link,
    // and the Compliance tab shows its status [17 Dec 2026, asked repeatedly].
    ...items.filter((i) => !waitingFor.includes(i) && i.id !== "identity").map((i) => ({ id: i.id, text: i.message, urgent: !!i.absolute, ...(ANCHOR_FOR[i.id] ? { href: goTo(ANCHOR_FOR[i.id]), button: BUTTON[i.id] ?? "Open" } : {}) })),
  ];
  const refreshSoon = decided && !!cf.file.nextRefreshOn && +cf.file.nextRefreshOn - Date.now() < 30 * 86_400_000 && cf.file.status !== "REFUSED" && cf.file.status !== "TERMINATED";
  if (refreshSoon) onOverview.add("refresh");

  const canDecide = !decided && !belowLimit && can(r, "client.accept");
  const here = `/app/clients/${fileId}?${tab !== "overview" ? `tab=${tab}&` : ""}`;
  // The steps this client needs, worked out once: shown in full on Compliance and as one "Next step" on the other tabs [18 Dec 2026].
  const plan = belowLimit ? null : (() => {
        // The app decides what this client needs and which way to do it: firm staff aren't compliance experts,
        // so each step shows one recommended action and why [17 Dec 2026].
        const natural = cf.party.kind === "NATURAL";
        const has = (id: string) => items.some((i) => i.id === id);
        const lvl = (lastRisk?.final ?? cf.risk.level).toUpperCase();
        const lvlName = lvl === "HIGH" ? "High" : lvl === "MEDIUM" ? "Medium" : "Low";
        const idOnly = cf.file.scope === "identification-only";
        const level = idOnly ? { name: "Identification only", why: "The service is outside the money-laundering rules, so you only identify and screen the client." }
          : cf.risk.eddRequired ? { name: "Enhanced checks", why: `High risk${cf.risk.factors.length ? `: ${cf.risk.factors.slice(0, 3).map((x) => x.label.toLowerCase()).join("; ")}` : ""}. High-risk clients need extra checks and a manager's approval.` }
          : { name: "Standard checks", why: `${lvlName} risk${cf.risk.factors.length ? `: ${cf.risk.factors.slice(0, 3).map((x) => x.label.toLowerCase()).join("; ")}` : ": nothing in the client's data raises it"}.` };
        const fullScreenDone = didit.some((x) => x.kind === "aml" && x.partyId === cf.party.id);
        const needFullScreen = diditEnabled() && !idOnly && lvl !== "LOW";
        const detailsMissing = has("purpose") || has("identification");
        type Step = { id: string; title: string; state: "done" | "todo" | "waiting"; note: string; action?: React.ReactNode; choice?: React.ReactNode; below?: React.ReactNode; extra?: React.ReactNode };
        const btn = "rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-ink hover:brightness-105";
        const steps: Step[] = [];
        if (natural) {
          // Seeing the ID in person (or national eID) is free and as valid as the paid remote check, so ask
          // a fact the user knows first: did you meet the client? [17 Dec 2026]
          const metForm = edit && (
            <ActionForm action={recordVerificationAction.bind(null, fileId)} className="mt-2 space-y-3 rounded-xl border border-border bg-background p-3" data-testid="met-form">
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">How did you check it? *</legend>
                <label className="flex items-center gap-2"><input type="radio" name="method" value="IN_PERSON" defaultChecked /> I saw their ID document in person</label>
                <label className="flex items-center gap-2"><input type="radio" name="method" value="EID" /> They used national eID with me</label>
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Document type" name="documentType" hint="e.g. ID card, passport. Not needed for eID." />
                <Field label="Document number" name="documentNumber" hint="Stored encrypted. Not needed for eID." autoComplete="off" />
              </div>
              <Field label="Why not national eID" name="fallbackReason" hint="Only for an ID document.">
                <select name="fallbackReason" className={sel} aria-label="Why not national eID" defaultValue="We met the client in person and checked the original ID document">
                  <option>We met the client in person and checked the original ID document</option>
                  <option>The client has no national eID</option>
                  <option>The client&apos;s eID can&apos;t be used with us</option>
                </select>
              </Field>
              <Submit>Record it (free)</Submit>
            </ActionForm>
          );
          const remote = !diditEnabled() ? null
            : detailsMissing && !idOnly ? { note: "Send the verification link: the client gives their details and checks their ID online in one go.", action: edit ? <Link href={`${here}dialog=link`} scroll={false} className={btn}>Send the verification link</Link> : undefined }
            : { note: "You already have their details, so send only the ID check: a photo of their ID and a selfie.", action: edit ? <ActionButton action={diditIdvAction.bind(null, fileId, undefined)} variant="primary">{`Send the ID check (${priceOf(pr?.idv)})`}</ActionButton> : undefined };
          const met = sp.met === "yes" ? "yes" : sp.met === "no" && remote ? "no" : null;
          const pill = (v: "yes" | "no", label: string) => <Link href={`${here}met=${v}${tab === "compliance" ? "#steps" : "#next-step"}`} scroll={false} aria-current={met === v ? "true" : undefined} className={`rounded-full border px-4 py-2 text-sm font-semibold ${met === v ? "border-accent bg-accent/10" : "border-border hover:border-accent"}`}>{label}</Link>;
          steps.push(cf.verifications.length ? { id: "identity", title: "Check their ID", state: "done", note: `Done ${toIsoDate(cf.verifications[0].verifiedAt)}.` }
            : linkOut ? { id: "identity", title: "Check their ID", state: "waiting", note: "Waiting for the client: it's part of the verification link." }
            : !remote ? { id: "identity", title: "Check their ID", state: "todo", note: "See their original ID document in person, or let them use national eID, then record it here.", below: metForm || undefined }
            : { id: "identity", title: "Check their ID", state: "todo",
                note: met === "yes" ? "Record what you checked. It's free." : met === "no" ? remote.note : "Did you meet the client and see their ID document (or did they use national eID with you)?",
                action: met === "no" ? remote.action : undefined,
                choice: edit ? <span className="flex flex-wrap gap-2" data-testid="met-question">{pill("yes", "Yes, I saw it")}{pill("no", "No")}</span> : undefined,
                below: met === "yes" ? metForm || undefined : undefined });
        } else {
          steps.push(cf.extracts.length ? { id: "register", title: "Check the company register", state: "done", note: "Done." }
            : { id: "register", title: "Check the company register", state: "todo", note: "Confirms the company exists and who runs it.", action: <Link href={goTo("identity")} className={btn}>Check the register</Link> });
          steps.push(!has("beneficial-owners") && !has("people-checks") ? { id: "owners", title: "Owners and directors", state: "done", note: "Recorded and checked." }
            : linkOut && has("beneficial-owners") ? { id: "owners", title: "Owners and directors", state: "waiting", note: "Waiting for the client to list them in the verification link." }
            : { id: "owners", title: "Owners and directors", state: "todo", note: has("beneficial-owners") ? "Record who owns or controls the company." : "Some people still need a check.", action: <Link href={goTo("ownership")} className={btn}>{has("beneficial-owners") ? "Add the owners" : "Check the people"}</Link> });
        }
        if (!natural) {
          // The person acting for the company (signs or pays): their ID and that they may act for it [17 Dec 2026].
          const rep = d.representativeCheck as { name: string; how: string; at: string } | undefined;
          const repForm = edit && (
            <ActionForm action={representativeCheckAction.bind(null, fileId)} className="mt-2 space-y-3 rounded-xl border border-border bg-background p-3" data-testid="rep-form">
              <Field label="Their name" name="repName" required hint="The person who signs or pays for the company." />
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">How did you check their ID? *</legend>
                <label className="flex items-center gap-2"><input type="radio" name="repHow" value="IN_PERSON" defaultChecked /> I saw their ID document in person</label>
                <label className="flex items-center gap-2"><input type="radio" name="repHow" value="EID" /> They signed with national eID</label>
                <label className="flex items-center gap-2"><input type="radio" name="repHow" value="VERIFIED_OWNER" /> They are an owner whose ID was already checked</label>
              </fieldset>
              <label className="flex items-start gap-2"><input type="checkbox" name="repAuthority" className="mt-1" /> <span>They may act for the company (e.g. a director in the register, or a power of attorney). *</span></label>
              <Submit>Record it</Submit>
            </ActionForm>
          );
          steps.push(rep ? { id: "representative", title: "The person acting for the company", state: "done", note: `${rep.name}: ID checked ${rep.at.slice(0, 10)}.` }
            : { id: "representative", title: "The person acting for the company", state: "todo", note: "Check the ID of the person who signs or pays for the company, and that they may act for it. Usually you see them in person anyway.", below: repForm || undefined });
        }
        steps.push(!detailsMissing ? { id: "details", title: "Details and purpose", state: "done", note: "Recorded." }
          : linkOut ? { id: "details", title: "Details and purpose", state: "waiting", note: "Waiting for the client: it's part of the verification link." }
          : { id: "details", title: "Details and purpose", state: "todo", note: "Why the client uses your service, and their basic details.", action: <Link href={goTo("client-data")} className={btn}>Add them</Link> });
        // Full screening is recommended for medium and high risk, not required by law: the PEP check can also be
        // the client's declaration plus your own check [17 Dec 2026].
        const fullOffer = needFullScreen && !fullScreenDone && can(r, "client.edit")
          ? <span className="mt-1 flex flex-wrap items-center gap-2"><span className="text-muted">Recommended: {lvlName.toLowerCase()} risk. Full screening also finds politically exposed persons and negative news the client may not tell you about. You may also ask the client and check yourself.</span><ActionButton action={diditScreenAction.bind(null, fileId, cf.party.id)}>{`Run full screening (${priceOf(pr?.screen)})`}</ActionButton></span>
          : undefined;
        steps.push(pending.length ? { id: "screening", title: "Screening", state: "todo", note: `${pending.length} possible ${pending.length === 1 ? "match" : "matches"}: decide if it's the same person.`, action: <Link href={goTo("screening")} className={btn}>Decide</Link> }
          : cf.screening.length || fullScreenDone ? { id: "screening", title: "Screening", state: "done", note: fullScreenDone ? "Full screening done. Sanctions lists are re-checked every day." : "No matches. Re-checked every day for free.", extra: fullOffer }
          : { id: "screening", title: "Screening", state: "todo", note: "Run the sanctions check. It's free.", action: can(r, "client.edit") ? <ActionButton action={rescreenAction.bind(null, fileId)} variant="primary">Screen for free</ActionButton> : undefined, extra: fullOffer });
        steps.push({ id: "risk", title: "Risk level", state: has("risk") ? "todo" : "done", note: has("risk") ? "Worked out once the details above are in." : `${lvlName}: worked out by the app from the client's data.`, ...(has("risk") ? {} : { action: undefined }) });
        if (cf.risk.eddRequired || cf.state.isPep) {
          const open = has("edd") || has("senior-approval") || has("pep-approval");
          steps.push({ id: "edd", title: "Enhanced checks and approval", state: open ? "todo" : "done", note: open ? (cf.state.isPep && !cf.risk.eddRequired ? "A politically exposed person needs a manager's approval." : "High risk: answer the extra questions and get a manager's approval.") : "Done.", action: open ? <Link href={goTo("edd")} className={btn}>Do the extra checks</Link> : undefined });
        }
        const allDone = steps.every((x) => x.state === "done");
        if (!decided) steps.push({ id: "accept", title: "Accept the client", state: "todo", note: allDone ? "Everything is done." : "Once the steps above are done.", action: allDone && canDecide ? <Link href={`${here}decide=accept`} scroll={false} className={btn}>Accept the client</Link> : undefined });
        const next = steps.find((x) => x.state === "todo");
        return { steps, next, level };
  })();
  stepsOn = tab === "compliance" && !!plan;
  const closeHref = tab !== "overview" ? `/app/clients/${fileId}?tab=${tab}` : `/app/clients/${fileId}`;

  // Card bodies, shown in their tab or expanded inside "Steps for this client" on Compliance [18 Dec 2026].
  const clientDataCard = (bare = false) => (
    <Card title="Client data" id="client-data" hide={!bare && !show("client-data")} bare={bare} className={cf.bo ? "" : "lg:col-span-2"}>
          {!!d.declaredSanctions && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-950 dark:border-red-800 dark:bg-red-950 dark:text-red-50">The client declared a sanctions link: {String(d.declaredSanctionsDetails ?? "no details given")}. Check it before doing anything else.</p>}
          {!!d.clientProposed && Object.keys(d.clientProposed as object).length > 0 && (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50" data-testid="client-proposed">
              <p className="font-medium">The client gave different values in the portal. The file keeps the current ones until you choose.</p>
              <ul className="space-y-1">
                {Object.entries(d.clientProposed as Record<string, string>).map(([k, val]) => (
                  <li key={k} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{LABELS[k] ?? k}: <strong>{String(val)}</strong> <span className="opacity-80">(on file: {String(d[k] ?? "—")})</span></span>
                    {edit && <ActionButton action={useClientValueAction.bind(null, fileId, k)}>Use client&apos;s value</ActionButton>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {Object.entries(d).filter(([k]) => k !== "portalDeclaration" && k !== "additionalEddCaseIds" && k !== "clientProposed" && k !== "receivedFrom").filter(([, v]) => v !== undefined && v !== "" && v !== false && !(Array.isArray(v) && v.length === 0) && typeof v !== "boolean").map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted">{LABELS[k] ?? k}</dt>
                <dd>{k === "riskFlags" ? (v as string[]).map((id) => RISK_FLAGS.find((x) => x.id === id)?.label ?? id).join("; ") : Array.isArray(v) ? v.join(", ") : String(v)}</dd>
              </div>
            ))}
            <dt className="text-muted">ID number</dt><dd>{cf.party.nationalIdEnc ? "Recorded (encrypted)" : "—"}</dd>
            {cf.isPep && (<><dt className="text-muted">PEP</dt><dd>Yes</dd></>)}
            {!!d.isPepFamilyOrAssociate && (<><dt className="text-muted">PEP family / associate</dt><dd>Yes</dd></>)}
            {cf.state.hasBearerShares && (<><dt className="text-muted">Bearer shares</dt><dd className="text-red-700 dark:text-red-300">Yes — cannot be accepted</dd></>)}
          </dl>
          <ActionForm action={updatePurposeAction.bind(null, fileId)}>
            <Field label="Purpose and intended nature" name="purpose" defaultValue={cf.file.purpose ?? ""} />
            {edit && <Submit variant="secondary">Save purpose</Submit>}
          </ActionForm>
        </Card>
  );
  const ownershipCard = (bare = false) => !cf.bo ? null : (
    <Card title="Directors and owners" id="ownership" hide={!bare && !show("ownership")} bare={bare}>
            {(() => {
              // One list: each person or company in the structure, how they're linked, and the check they need [18 Dec 2026].
              const people = cf.checks.filter((c) => c.partyId !== cf.party.id);
              const linkText = (l: (typeof cf.tree.links)[number]) => {
                const of = cf.tree.parties.get(l.ownedId)?.displayName;
                const where = l.ownedId === cf.party.id ? "" : ` of ${of}`;
                return l.type === "SHAREHOLDING" ? `${Number(l.pct)}%${where}` : l.type === "DIRECTOR" ? `director${where}${l.controlDescription ? ` (${l.controlDescription})` : ""}` : `controls${where}: ${l.controlDescription}`;
              };
              const listed = new Set(people.map((c) => c.partyId));
              const other = cf.tree.links.filter((l) => !listed.has(l.ownerId));
              if (!people.length && !other.length) return <p className="text-sm text-muted">No directors or owners recorded yet.</p>;
              return (
                <ul className="divide-y divide-border rounded-lg border border-border text-sm" data-testid="checks-per-person">
                  {people.map((c) => {
                    const links = cf.tree.links.filter((l) => l.ownerId === c.partyId);
                    return (
                      <li key={c.partyId} className="space-y-1 px-3 py-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            <span className="font-medium">{c.name}</span>
                            <span className="text-muted"> · {c.roles.map((r) => ROLE_TEXT[r] ?? r).join(", ")}</span>
                          </span>
                          {c.done ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900 dark:bg-green-900/40 dark:text-green-200">Done</span> : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Needed</span>}
                        </div>
                        <p className="text-xs text-muted" title={c.required.why}>{[...links.map(linkText), c.required.label + (c.evidence.screened ? " · screened" : " · not screened yet")].join(" · ")}</p>
                        {edit && (
                          <div className="flex flex-wrap items-center gap-2">
                            {diditEnabled() && c.kind === "NATURAL" && !c.evidence.identityVerified && (c.required.level === "full" ? !c.done : matchedParties.has(c.partyId)) && (
                              <ActionButton action={diditIdvAction.bind(null, fileId, c.partyId)}>{`Send ID check (${priceOf(pr?.idv)})`}</ActionButton>
                            )}
                            {links.map((l) => <ActionButton key={l.id} action={removeLinkAction.bind(null, fileId, l.id)}>{links.length > 1 ? `Remove (${linkText(l)})` : "Remove"}</ActionButton>)}
                          </div>
                        )}
                      </li>
                    );
                  })}
                  {other.map((l) => (
                    <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span><span className="font-medium">{cf.tree.parties.get(l.ownerId)?.displayName}</span> <span className="text-muted">· {linkText(l)}</span></span>
                      {edit && <ActionButton action={removeLinkAction.bind(null, fileId, l.id)}>Remove</ActionButton>}
                    </li>
                  ))}
                </ul>
              );
            })()}
            <div>
              <h3 className="text-sm font-semibold">Beneficial owners (worked out from the above)</h3>
              {cf.bo.beneficialOwners.length ? (
                <ul className="text-sm">
                  {cf.bo.beneficialOwners.map((b) => (
                    <li key={b.personId}><strong>{b.name}</strong> — {b.effectivePct}% <span className="text-muted">{b.reasons.join("; ")}</span></li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Nobody reaches 25% or has control by other means.</p>
              )}
              {cf.bo.candidates.filter((c) => !c.isBeneficialOwner).length > 0 && (
                <p className="text-xs text-muted">Below threshold: {cf.bo.candidates.filter((c) => !c.isBeneficialOwner).map((c) => `${c.name} ${c.effectivePct}%`).join(", ")}</p>
              )}
              {cf.branches && cf.branches.branches.length > 0 && (
                <div className="space-y-2" data-testid="ownership-branches">
                  <p className="text-sm font-medium">
                    Ownership still to trace{cf.branches.openCount ? ` — ${cf.branches.openCount} open branch(es), ${cf.branches.openPct}% of the client` : " — all branches closed"}
                  </p>
                  <ul className="divide-y divide-border rounded-lg border border-border text-sm">
                    {cf.branches.branches.map((b) => {
                      const name = cf.tree.parties.get(b.entityId)?.displayName ?? "?";
                      return (
                        <li key={`${b.entityId}-${b.gap}`} className="space-y-2 px-3 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <span className="font-medium">{name}</span>
                              <span className="text-muted"> · {b.gap === "no-owners" ? "no owners recorded" : `${b.unaccountedPct}% of its shares not accounted for`} · {b.effectivePct}% of the client</span>
                            </span>
                            {b.status === "open" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Open</span>}
                            {b.status === "below-threshold" && <span className="text-xs text-muted">Closed: open branches together are below {cf.bo!.thresholdPct}%</span>}
                            {b.status === "declared" && (
                              <span className="flex items-center gap-2 text-xs text-muted">
                                Closed: {LOOK_THROUGH_REASONS[b.reason ?? ""] ?? b.reason}
                                {edit && <ActionButton action={reopenLookThroughAction.bind(null, fileId, b.entityId)}>Reopen</ActionButton>}
                              </span>
                            )}
                          </div>
                          {b.status === "open" && edit && (
                            <details className="rounded border border-border p-2">
                              <summary className={ACTION_SUMMARY}>No further look-through needed</summary>
                              <ActionForm action={declareLookThroughAction.bind(null, fileId, b.entityId)} className="mt-2 space-y-2">
                                <Field label="Reason" name="reason" required>
                                  <select name="reason" defaultValue="" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" aria-label="Reason">
                                    <option value="" disabled>Choose…</option>
                                    {Object.entries(LOOK_THROUGH_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                  </select>
                                </Field>
                                <Field label="Basis / steps taken" name="note" hint="Source (register, client declaration, stock exchange) or the steps you took." />
                                <Submit variant="secondary">Close branch</Submit>
                              </ActionForm>
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {cf.branches.openCount > 0 && <p className="text-xs text-muted">Add the owners of an open branch below, or record why no further look-through is needed.</p>}
                </div>
              )}
              {cf.sanctions.sanctionedOwnershipPct > 0 && (
                <p className="text-sm">Sanctioned ownership through the structure: {cf.sanctions.sanctionedOwnershipPct}%{cf.sanctions.affected ? " — client is sanctions-affected" : ""}</p>
              )}
            </div>
            {edit && (
              <details className="rounded border border-border p-3">
                <summary className={ACTION_SUMMARY}><Plus aria-hidden className="h-4 w-4" />Add a director, shareholder or controller</summary>
                <ActionForm action={addOwnerAction.bind(null, fileId)} className="mt-3 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Of entity" name="ownedId">
                      <select name="ownedId" className={sel} aria-label="Of entity">
                        {entityOptions.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                      </select>
                    </Field>
                    <Field label="Link" name="linkType">
                      <select name="linkType" className={sel} aria-label="Link">
                        <option value="SHAREHOLDING">Shareholder</option>
                        <option value="DIRECTOR">Director or board member</option>
                        <option value="CONTROL">Controls it by other means</option>
                      </select>
                    </Field>
                    <Field label="% held (shareholders)" name="pct" type="number" inputMode="decimal" />
                  </div>
                  <Field label="Position, or how they control it" name="controlDescription" hint="e.g. CEO, board member, appoints the board" />
                  <PartyFields prefix="owner." compact />
                  <Submit variant="secondary">Add</Submit>
                </ActionForm>
              </details>
            )}
            {cf.bo.requiresSmoFallback && (
              <div className="space-y-2">
                {smo && cf.smoFallbackOk ? (
                  <p className="text-sm">No BO — SMO recorded: {smo.officials.map((o) => `${o.name} (${o.position})`).join(", ")}.</p>
                ) : null}
                {edit && (
                  <details className="rounded border border-border p-3" open={!smo}>
                    <summary className={ACTION_SUMMARY}>No beneficial owner found? Record senior managing officials</summary>
                    <ActionForm action={saveSmoAction.bind(null, fileId)} className="mt-3 space-y-4">
                      <Field label="Senior managing officials (one per line: name, position)" name="officials">
                        <textarea name="officials" rows={3} className={area} aria-label="Senior managing officials" defaultValue={smo?.officials.map((o) => `${o.name}, ${o.position}`).join("\n") || registerOfficers} />
                      </Field>
                      <Field label="Steps taken to identify a beneficial owner" name="stepsTaken">
                        <textarea name="stepsTaken" rows={3} className={area} aria-label="Steps taken" defaultValue={smo?.stepsTaken} />
                      </Field>
                      <Submit variant="secondary">Record</Submit>
                    </ActionForm>
                  </details>
                )}
              </div>
            )}
          </Card>
  );
  const idCard = (bare = false) => (
    <Card title="ID check" id="identity" hide={!bare && !show("identity")} bare={bare}>
            {cf.verifications.length ? (
              <ul className="space-y-2 text-sm">
                {cf.verifications.map((v) => (
                  <li key={v.id} className="flex items-start gap-2 rounded-xl bg-green-50 px-3 py-2 text-green-950 dark:bg-green-950 dark:text-green-100">
                    <CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
                    <span><span className="font-semibold">Verified</span> · {v.method === "EID" ? "national eID" : v.method === "IN_PERSON" ? "in person, ID document seen" : "remote ID check (document and selfie)"}{v.providerRef && v.provider !== "Didit" ? ` · ${v.providerRef}` : ""} · {toIsoDate(v.verifiedAt)}</span>
                  </li>
                ))}
              </ul>
            ) : linkOut ? (
              <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-950 dark:bg-sky-950 dark:text-sky-100" data-testid="identity-waiting">
                <span className="font-semibold">Waiting for the client.</span> The verification link sent on {toIsoDate(linkOut.createdAt)} includes the ID check.
              </p>
            ) : (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100" data-testid="identity-missing">
                <span className="font-semibold">ID not checked yet.</span> {diditEnabled() ? "Send the client an ID check, or record one you did yourself." : "Record how you checked their identity."}
              </p>
            )}
            {mismatches?.length ? <p className="text-sm text-red-700 dark:text-red-300">The ID check differs from the file: {mismatches.join("; ")}. Correct the file or ask the client.</p> : null}
            {diditEnabled() && !cf.verifications.length && !linkOut && (() => {
              const lastIdv = idvSessions[0];
              return (
                <div className="space-y-2 text-sm" data-testid="didit-idv">
                  {lastIdv && !lastIdv.importedAt && (
                    <p className="flex flex-wrap items-center gap-2 text-muted">
                      Identity check sent {toIsoDate(lastIdv.createdAt)}: {/approved/i.test(lastIdv.status) ? "passed, importing the result" : /declined/i.test(lastIdv.status) ? "not passed" : /review/i.test(lastIdv.status) ? "being reviewed" : "waiting for the client"}.
                      <ActionButton action={diditRefreshAction.bind(null, fileId, lastIdv.diditSessionId)}>Check for the result</ActionButton>
                    </p>
                  )}
                  {edit && (
                    <div className="flex flex-wrap items-center gap-2">
                      <ActionButton action={diditIdvAction.bind(null, fileId, undefined)} variant="primary">{lastIdv ? `Send a new ID check only (${priceOf(pr?.idv)})` : `Send ID check only (${priceOf(pr?.idv)})`}</ActionButton>
                      <Help>Only the ID check, without the verification link&apos;s form: the client gets an email to photograph their ID document and take a selfie. Use it when you already have their details. The result is added here automatically.</Help>
                    </div>
                  )}
                </div>
              );
            })()}
            {edit && !cf.verifications.length && (
              <details className="rounded border border-border p-3" open={!diditEnabled()}>
                <summary className={ACTION_SUMMARY}>Or record a check you did yourself (free): in person or eID</summary>
                <div className="mt-3">
              <div className="mb-3"><AttachFile fileId={fileId} kind="id" label="Copy of the ID document (optional)" /></div>
              <ActionForm action={recordVerificationAction.bind(null, fileId)}>
                <Field label="Method" name="method" required>
                  <select name="method" className={sel} aria-label="Method" defaultValue="IN_PERSON">
                    <option value="EID">National eID</option>
                    <option value="IN_PERSON">In person with ID document</option>
                    <option value="DOCUMENT_NFC_LIVENESS">Remote: document + NFC chip + liveness</option>
                  </select>
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Document type" name="documentType" hint="e.g. ID card, passport" />
                  <Field label="Document number" name="documentNumber" hint="Stored encrypted." autoComplete="off" />
                  <Field label="eID scheme / assurance level" name="assuranceLevel" hint="e.g. your country's national eID app, high" />
                  <Field label="Provider" name="provider" />
                </div>
                <Field label="Why national eID wasn't used" name="fallbackReason" hint="Required for in-person or remote document checks." />
                <Submit variant="secondary">Record verification</Submit>
              </ActionForm>
                </div>
              </details>
            )}

          </Card>
  );
  const registerCard = (bare = false) => (
    <Card title="Company register" id="identity" hide={!bare && !show("extract")} bare={bare} className="lg:col-span-2">
            {cf.extracts.length ? (
              <ul className="space-y-3 text-sm">
                {cf.extracts.map((x) => {
                  const xd = x.data as { level?: string; kybResponseId?: string | null; extractDate?: string; notes?: string; provider?: string; registryStatus?: string | null; tierDelivered?: string | null; ownershipStatus?: string | null; sandbox?: boolean; warnings?: string[]; people?: { name: string; entityType: string; roles: string[]; designation?: string; ownershipPct: number | null; effectivePct: number | null; addedPartyId: string | null; active: boolean; isPep?: boolean; pepFunction?: string; email?: string; birthDate?: string }[] };
                  return (
                    <li key={x.id} className="space-y-2">
                      <p>
                        <span className="font-medium">{x.register.replace(/ via Didit$/, "")}</span> · {String(xd.extractDate ?? "")}
                        {xd.registryStatus && <> · status <span className={/^(active|registered|live)$/i.test(xd.registryStatus) ? "" : "font-semibold text-red-700 dark:text-red-300"}>{xd.registryStatus}</span></>}
                        {xd.sandbox && " · sandbox"}
                        {xd.notes ? ` · ${xd.notes}` : ""}
                      </p>
                      {xd.provider === "Didit" && xd.level === "lite" && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                          <span>Company and status check — ownership not included.</span>
                          {edit && <span>Need the owners? Search the register again and choose <strong>Full ownership</strong> ({priceOf(pr?.kybFull(kybCountryCode))}).</span>}
                        </div>
                      )}
                      {xd.provider === "Didit" && xd.level !== "lite" && xd.ownershipStatus && xd.ownershipStatus !== "delivered" && <p className="text-xs text-muted">The register gave no ownership data ({xd.ownershipStatus}). Ask the client for the shareholder register and declare the owners below.</p>}
                      {xd.provider === "CLIENT" && (
                        <div className="rounded-lg border border-sky-300 bg-sky-50 p-3 text-xs text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-50" data-testid="client-declared-note">
                          <p className="font-medium">Declared by the client. Check each person against the register and their documents, then add them. Nothing was added automatically.</p>
                        </div>
                      )}
                      {xd.provider === "AI" && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100" data-testid="ai-ownership-note">
                          <p className="font-medium">Drafted by AI. Check every name and percentage against the document before you add it.</p>
                          {xd.warnings?.length ? <ul className="mt-1 list-disc pl-4">{xd.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul> : null}
                        </div>
                      )}
                      {xd.people?.length ? (
                        <ul className="divide-y divide-border rounded-lg border border-border" data-testid="register-people">
                          {xd.people.map((p, i) => {
                            const canAdd = !p.addedPartyId && ((p.ownershipPct ?? 0) > 0 || (p.entityType === "person" && (p.roles.includes("ubo") || p.roles.includes("director"))) || p.roles.some((r) => ["trustee", "settlor", "protector", "beneficiary", "nominee"].includes(r)));
                            return (
                              <li key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                <span>
                                  {p.name}
                                  <span className="text-muted"> · {[p.entityType === "company" ? "company" : null, ...p.roles.filter((r) => r !== "officer").map((r) => (r === "ubo" ? "beneficial owner" : r)), p.designation, p.ownershipPct !== null ? `${p.ownershipPct}% direct` : null, p.effectivePct !== null && p.effectivePct !== p.ownershipPct ? `${p.effectivePct}% effective` : null, p.birthDate ? `born ${p.birthDate}` : null, p.isPep ? `declared PEP${p.pepFunction ? `: ${p.pepFunction}` : ""}` : null, p.email ?? null, p.active ? null : "former"].filter(Boolean).join(" · ")}</span>
                                </span>
                                {p.addedPartyId ? <span className="text-xs text-muted">In the structure</span> : canAdd && edit ? <ActionButton action={kybAddPersonAction.bind(null, fileId, x.id, i)}>{(p.ownershipPct ?? 0) > 0 || p.roles.includes("ubo") ? "Add to ownership" : "Add as director"}</ActionButton> : null}
                              </li>
                            );
                          })}
                        </ul>
                      ) : null}
                      {edit && (xd.people ?? []).filter((p) => !p.addedPartyId && ((p.ownershipPct ?? 0) > 0 || (p.entityType === "person" && (p.roles.includes("ubo") || p.roles.includes("director"))) || p.roles.some((r) => ["trustee", "settlor", "protector", "beneficiary", "nominee"].includes(r)))).length > 1 && (
                        <ActionButton action={kybAddAllAction.bind(null, fileId, x.id)} variant="secondary">Add all</ActionButton>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : !edit ? (
              <p className="text-sm text-muted">No register extract yet.</p>
            ) : null}
            {edit && aiOn && (
              <details className="rounded border border-border p-3" data-testid="ai-ownership">
                <summary className={ACTION_SUMMARY}>Draft the owners from a document (AI)</summary>
                <div className="mt-3 space-y-2 text-sm">
                  <AttachFile fileId={fileId} kind="shareholder-register" label="Shareholder register or trust deed" />
                  <div className="flex items-start gap-2 text-muted"><p>Then choose it below.</p><Help>The AI reads the document and lists the owners and controllers it names; you then check each one and add it. Nothing is added automatically.</Help></div>
                  {documents.filter((doc) => ["application/pdf", "image/png", "image/jpeg"].includes(doc.mimeType) && doc.malwareScan !== "quarantined").length ? (
                    <ActionForm action={aiOwnershipDraftAction.bind(null, fileId)}>
                      <Field label="Document" name="documentId" required>
                        <select name="documentId" className={sel} aria-label="Document">
                          {documents.filter((doc) => ["application/pdf", "image/png", "image/jpeg"].includes(doc.mimeType) && doc.malwareScan !== "quarantined").map((doc) => <option key={doc.id} value={doc.id}>{doc.fileName} · {doc.kind} · {doc.uploadedAt.toISOString().slice(0, 10)}</option>)}
                        </select>
                      </Field>
                      <Submit variant="secondary">Draft the owners</Submit>
                    </ActionForm>
                  ) : null}
                </div>
              </details>
            )}
            {kybSessions.filter((k) => !k.importedAt).map((k) => (
              <div key={k.id} className="flex items-center justify-between gap-2 text-sm">
                <span>Register check of {k.createdAt.toISOString().slice(0, 10)} · {k.status}</span>
                <ActionButton action={kybRefreshAction.bind(null, fileId, k.diditSessionId)}>Refresh</ActionButton>
              </div>
            ))}
            {edit && (() => {
              // Two options, free first [18 Dec 2026]: the firm can always check the register itself; the app can also do it for a fee.
              const reg = cf.profile.boRegister;
              const options = (
                <div className={`grid gap-4 ${diditEnabled() ? "lg:grid-cols-2" : ""}`} data-testid="register-options">
                  <section className="space-y-3 rounded-xl border-2 border-green-500 p-4" data-testid="register-free">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <h3 className="font-semibold">Option 1: Check it yourself · Free</h3>
                        <Help>You look the company up in the official business register and save a copy here. It&apos;s free, takes a few minutes, and counts just the same as the automatic check. You then add the directors and owners yourself, in Directors and owners.</Help>
                      </div>
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-900 dark:bg-green-900/40 dark:text-green-200">Recommended</span>
                    </div>
                    <ol className="list-decimal space-y-1 pl-5 text-sm">
                      <li>Open the company&apos;s business register{reg?.channel?.startsWith("http") ? <> (in your country: <a href={reg.channel} target="_blank" rel="noopener noreferrer" className="text-accent underline">{reg.name}</a>)</> : null} and find the company.</li>
                      <li>Check that it&apos;s active, and who runs and owns it.</li>
                      <li>Save the extract or a screenshot and record it here.</li>
                    </ol>
                    <AttachFile fileId={fileId} kind="company-extract" label="The register extract (optional)" />
                    <ActionForm action={recordExtractAction.bind(null, fileId)}>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field label="Register" name="register" defaultValue={reg?.name ?? ""} hint="Business or BO register" />
                        <Field label="Extract date" name="extractDate" type="date" />
                      </div>
                      <Field label="Notes / differences found" name="notes" />
                      <Submit variant="secondary">Record extract</Submit>
                    </ActionForm>
                  </section>
                  {diditEnabled() && (
                    <section className="space-y-3 rounded-xl border border-border p-4" data-testid="register-auto">
                      <div className="flex items-start gap-2">
                        <h3 className="font-semibold">Option 2: Let the app do it · from {priceOf(pr?.kybLite)}</h3>
                        <Help>{`The app looks the company up in the official register for you, saves the extract, and lists its directors and owners so you can add them with one click. Searching is free: you pay only when you add the company you found (${priceOf(pr?.kybLite)} for company and status, ${priceOf(pr?.kybFull(kybCountryCode))} with full ownership). Handy for companies from other countries or with several layers of owners.`}</Help>
                      </div>
                    <KybSearch
                      fileId={fileId}
                      name={String((cf.party.details as { name?: string }).name ?? cf.party.displayName)}
                      registrationNumber={String((cf.party.details as { registrationNumber?: string }).registrationNumber ?? "")}
                      country={String((cf.party.details as { countryOfCreation?: string }).countryOfCreation ?? s.firm.homeState)}
                      litePrice={priceOf(pr?.kybLite)}
                      fullPrice={priceOf(pr?.kybFull(kybCountryCode))}
                      packPrice={priceOf(pr?.searchPack)}
                      ownersRecorded={cf.tree.links.some((l) => l.ownedId === cf.party.id)}
                      search={kybStatus ? { blocked: kybStatus.state.blocked, remaining: kybStatus.state.remaining, message: kybStatus.state.blocked ? searchLimitMessage(kybStatus.state.limit, kybStatus.state.blockedUntil!, pr?.searchPack) : null, recent: kybStatus.recent.map((r) => ({ at: r.at.toISOString().slice(0, 16).replace("T", " "), query: r.query, country: r.country, results: (r.results as { name: string; registrationNumber: string | null }[]).slice(0, 5) })) } : null}
                    />
                    </section>
                  )}
                </div>
              );
              return cf.extracts.length ? (
                <details>
                  <summary className={ACTION_SUMMARY}>Check the register again</summary>
                  <div className="mt-3">{options}</div>
                </details>
              ) : options;
            })()}
            {can(r, "client.edit") && cf.extracts.length > 0 && (
              <details className="rounded border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium">The register differs from what the client declared</summary>
                <ActionForm action={openDiscrepancyAction.bind(null, fileId)} className="mt-2 space-y-2">
                  <Field label="Describe the difference" name="description" required />
                  <Submit variant="secondary">Open discrepancy (14-day clock)</Submit>
                </ActionForm>
              </details>
            )}
            
          </Card>
  );
  const screeningCard = (bare = false) => (
    <Card title="Screening: sanctions and PEP" id="screening" hide={!bare && !show("screening")} bare={bare} className={cf.party.kind === "NATURAL" ? "" : "lg:col-span-2"}>
          {(() => {
            const last = cf.screening[0]?.screenedAt;
            const people = cf.tree.parties.size;
            const fullDone = didit.filter((x) => x.kind === "aml");
            const recommended = (lastRisk?.final ?? cf.risk.level).toUpperCase() !== "LOW";
            return (
              <>
                {pending.length ? (
                  <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-950 dark:bg-red-950 dark:text-red-100"><span className="font-semibold">{pending.length} possible {pending.length === 1 ? "match" : "matches"} to check.</span> Decide each one below.</p>
                ) : last ? (
                  <p className="flex items-start gap-2 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-950 dark:bg-green-950 dark:text-green-100"><CheckCircle2 aria-hidden className="mt-0.5 h-5 w-5 shrink-0" /><span><span className="font-semibold">No matches.</span> {people > 1 ? `All ${people} people and companies were` : "Checked"} {people > 1 ? "checked" : ""} on {toIsoDate(last)}.{fullDone.length ? ` Full screening done ${toIsoDate(fullDone[0].createdAt)}.` : ""}</span></p>
                ) : (
                  <p className="rounded-xl bg-surface px-3 py-2 text-sm">Not screened yet.</p>
                )}
                {pending.map((x) => {
                  const m = x.matchData as { matchedName: string; score: number; reasons: string[]; reference?: string };
                  return (
                    <div key={x.id} className="space-y-2 rounded-xl border border-red-300 p-3 text-sm">
                      <p><strong>{cf.tree.parties.get(x.partyId)?.displayName}</strong> may be <strong>&quot;{m.matchedName}&quot;</strong> on a sanctions list.</p>
                      <ul className="list-disc pl-5 text-muted">{m.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
                      {can(r, "client.edit") && (
                        <ActionForm action={decideMatchAction.bind(null, fileId, x.id)} className="space-y-2">
                          <div className="flex gap-4">
                            <label className="flex items-center gap-1"><input type="radio" name="decision" value="FALSE_POSITIVE" defaultChecked /> Not the same person</label>
                            <label className="flex items-center gap-1"><input type="radio" name="decision" value="TRUE_MATCH" /> Same person</label>
                          </div>
                          <Field label="Reason for your decision" name="comment" required />
                          <Submit variant="secondary">Record decision</Submit>
                        </ActionForm>
                      )}
                    </div>
                  );
                })}
                {decidedHits.length > 0 && (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted">Decided matches ({decidedHits.length})</summary>
                    <ul>{decidedHits.map((x) => <li key={x.id}>{(x.matchData as { matchedName: string }).matchedName}: {x.decision === "TRUE_MATCH" ? "same person" : "not the same person"}. {x.comment}</li>)}</ul>
                  </details>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {can(r, "client.edit") && !last && <ActionButton action={rescreenAction.bind(null, fileId)} variant={recommended && diditEnabled() ? undefined : "primary"}>Screen now (free)</ActionButton>}
                  {can(r, "client.edit") && diditEnabled() && (
                    <ActionButton action={diditScreenAction.bind(null, fileId, cf.party.id)} variant={recommended ? "primary" : undefined}>{`Full screening: PEP, sanctions and negative news (${priceOf(pr?.screen)})`}</ActionButton>
                  )}
                  {diditEnabled() && !fullDone.length && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${recommended ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" : "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-200"}`} data-testid="full-screen-recommended">{recommended ? `Recommended: ${(lastRisk?.final ?? cf.risk.level).toLowerCase()} risk` : "Not needed: low risk"}</span>}
                  {last && <a href={`/api/screening-report/${fileId}`} className="rounded-full border border-border px-4 py-2 text-sm font-semibold hover:border-accent">Download report (PDF)</a>}
                  <Help>Everyone is checked against the official EU and UN sanctions lists every day, for free. Full screening also finds politically exposed persons (PEPs) and their family, other countries&apos; sanctions lists and negative news. There is no official PEP list, so without it you rely on what the client tells you. Recommended for medium and high-risk clients. You may also ask the client whether they are a politically exposed person and check it yourself.</Help>
                </div>
                {can(r, "client.edit") && diditEnabled() && people > 1 && (
                  <details className="text-sm" data-testid="didit-screen">
                    <summary className={ACTION_SUMMARY}>Full screening for someone else in the structure</summary>
                    <ul className="mt-2 space-y-1">
                      {[...cf.tree.parties.values()].filter((p) => p.id !== cf.party.id).map((p) => {
                        const done = didit.find((x) => x.kind === "aml" && x.partyId === p.id);
                        return (
                          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span>{p.displayName}{done ? <span className="text-muted"> · done {toIsoDate(done.createdAt)}</span> : null}</span>
                            <ActionButton action={diditScreenAction.bind(null, fileId, p.id)}>{`Screen (${priceOf(pr?.screen)})`}</ActionButton>
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </>
            );
          })()}
        </Card>
  );
  const riskCard = (bare = false) => (
    <Card title="Risk assessment" id="risk" hide={!bare && !show("risk")} bare={bare}>
        {(() => {
          const lvl = (lastRisk?.final ?? cf.risk.level).toUpperCase();
          const tone = lvl === "HIGH" ? "bg-red-50 text-red-950 dark:bg-red-950 dark:text-red-100" : lvl === "MEDIUM" ? "bg-amber-50 text-amber-950 dark:bg-amber-950 dark:text-amber-100" : "bg-green-50 text-green-950 dark:bg-green-950 dark:text-green-100";
          const dot = lvl === "HIGH" ? "bg-red-500" : lvl === "MEDIUM" ? "bg-amber-500" : "bg-green-500";
          return (
            <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 ${tone}`} data-testid="risk-level">
              <span className="flex items-center gap-2 text-base font-semibold"><span aria-hidden className={`h-3 w-3 rounded-full ${dot}`} />{lvl === "HIGH" ? "High" : lvl === "MEDIUM" ? "Medium" : "Low"} risk</span>
              <span className="text-sm">Score {cf.risk.score}{cf.risk.eddRequired ? " · enhanced checks needed" : ""}</span>
            </div>
          );
        })()}
        {cf.risk.factors.length ? (
          <div className="space-y-1">
            <p className="text-sm font-medium">What raises the score</p>
            <ul className="space-y-1 text-sm">
              {cf.risk.factors.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface px-3 py-2">
                  <span>{f.label}{f.forcesHigh ? <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-900 dark:bg-red-900/40 dark:text-red-200">makes it high risk</span> : null}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${f.forcesHigh || f.points >= 3 ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200" : f.points >= 2 ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200" : "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200"}`}>+{f.points}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted">Nothing in the client&apos;s data raises the risk.</p>
        )}
        {lastRisk?.overrideReason && <p className="text-sm">Override to {lastRisk.final}: {lastRisk.overrideReason}</p>}
        {can(r, "risk.override") && (
          <details className="rounded border border-border p-3">
            <summary className={ACTION_SUMMARY}>Override the risk level (Compliance Officer)</summary>
            <ActionForm action={riskOverrideAction.bind(null, fileId)} className="mt-3 space-y-3">
              <Field label="New level" name="level">
                <select name="level" className={sel} aria-label="New level" defaultValue="HIGH">
                  <option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option>
                </select>
              </Field>
              <Field label="Written reason" name="reason" required />
              <Submit variant="secondary">Override</Submit>
            </ActionForm>
          </details>
        )}
      </Card>
  );
  const eddCard = (bare = false) => (
    <Card title="Enhanced checks" id="edd" hide={!bare && !show("edd")} bare={bare}>
          {cf.risk.eddRequired && (
            <ActionForm action={eddChecklistAction.bind(null, fileId)} className="space-y-2">
              {EDD_CHECKLIST.map((i) => (
                <label key={i.id} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name={`edd.${i.id}`} defaultChecked={checklist.has(i.id)} disabled={!(edit || (riskRaised && can(r, "client.edit")))} className="mt-1" /> {i.label}
                </label>
              ))}
              {(edit || (riskRaised && can(r, "client.edit"))) && <Submit variant="secondary">Save checklist</Submit>}
            </ActionForm>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {cf.risk.eddRequired && (
              <div className="space-y-2 text-sm">
                <h3 className="font-semibold">Manager&apos;s approval</h3>
                {cf.approvals.edd ? <p>Approved.</p> : can(r, "approve.management") ? (
                  <ActionForm action={seniorApprovalAction.bind(null, fileId, "edd")}>
                    <Field label="Reasons" name="reason" required />
                    <Submit variant="secondary">Approve</Submit>
                  </ActionForm>
                ) : <p className="text-muted">Needs an Owner (management body).</p>}
              </div>
            )}
            {cf.state.isPep && (
              <div className="space-y-2 text-sm">
                <h3 className="font-semibold">PEP: approval to establish or continue</h3>
                {cf.approvals.pep ? <p>Approved.</p> : can(r, "approve.management") ? (
                  <ActionForm action={seniorApprovalAction.bind(null, fileId, "pep")}>
                    <Field label="Reasons, incl. source of wealth and funds" name="reason" required />
                    <Submit variant="secondary">Approve PEP relationship</Submit>
                  </ActionForm>
                ) : <p className="text-muted">Needs an Owner (management body).</p>}
              </div>
            )}
          </div>
        </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm text-muted">{cf.party.kind === "NATURAL" ? "Individual" : String(d.legalForm ?? "") || "Entity"} · Client · ID {fileId.slice(0, 8)}</p>
          <h1 className="text-3xl">{cf.party.displayName}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            {belowLimit ? <Chip tone="grey">One-off, under €{EU_CORE.cdd.occasionalTransactionEUR.toLocaleString("en-IE")}</Chip> : <StatusChip status={cf.file.status} ready={!decided && items.length === 0} />}
            <RiskChip level={lastRisk?.final ?? cf.risk.level} />
            {cf.file.scope === "identification-only" && <Chip tone="grey">Identification only</Chip>}
            <span className="sr-only">{STATUS[cf.file.status]} · Risk {lastRisk?.final ?? cf.risk.level.toUpperCase()}</span>
            {lastRisk?.overrideReason ? <span className="text-muted">(calculated {lastRisk.calculated}, overridden)</span> : null}
          </p>
        </div>
        {(() => {
          const canShare = can(r, "approve.compliance");
          const canScope = cf.file.scope === "identification-only" ? can(r, "client.edit") : !decided && can(r, "gate.override");
          // Available at every stage, not only after acceptance: suspicions during onboarding or a refused client must be reported too.
          const canReport = can(r, "case.raise");
          if (!edit && !canDecide && !canShare && !canScope && !canReport) return null;
          return (
            <nav aria-label="Actions" className="flex flex-wrap items-start gap-2 text-sm" data-testid="action-strip">
              {canDecide && <Link href={`${here}decide=accept`} scroll={false} className="rounded-full bg-brand px-4 py-2 font-semibold text-brand-ink hover:brightness-105">Accept client</Link>}
              {canDecide && <Link href={`${here}decide=refuse`} scroll={false} className="rounded-full border border-red-600 px-4 py-2 font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950">Refuse client</Link>}
              {(canShare || canScope || edit) && (
                <details className="relative" data-testid="more-actions">
                  <summary className="cursor-pointer list-none rounded-full border border-border px-4 py-2 font-semibold hover:border-accent">More ▾</summary>
                  <div className="absolute right-0 z-30 mt-1 w-64 rounded-xl border border-border bg-background p-1 shadow-xl">
                    {edit && <Link href={`${here}dialog=link`} scroll={false} className="block rounded-lg px-3 py-2 hover:bg-surface">{activeLink ? "Verification link (sent)" : "Send verification link"}</Link>}
                    {canShare && <Link href={`${here}dialog=share`} scroll={false} className="block rounded-lg px-3 py-2 hover:bg-surface">Share with another firm</Link>}
                    {canScope && <Link href={`${here}dialog=scope`} scroll={false} className="block rounded-lg px-3 py-2 hover:bg-surface">{cf.file.scope === "identification-only" ? "Stop identification only" : "Record as identification only"}</Link>}
                  </div>
                </details>
              )}
              {canReport && <Link href={`${here}dialog=suspicion`} scroll={false} className="inline-flex items-center gap-1.5 rounded-full border-2 border-red-600 px-4 py-2 font-semibold text-red-700 hover:bg-red-50 dark:border-red-500 dark:text-red-300 dark:hover:bg-red-950" data-testid="report-suspicion"><ShieldAlert aria-hidden className="h-4 w-4" />Report suspicion</Link>}
            </nav>
          );
        })()}
      </div>

      {tab !== "compliance" && plan && !decided && (() => {
        // One "Next step" on every tab: staff don't have to know when to send the verification link or what comes next [18 Dec 2026].
        const x = plan.steps.find((st) => st.state !== "done");
        if (!x || (tab === "overview" && x.id === "accept")) return null;
        const waiting = x.state === "waiting";
        return (
          <section id="next-step" data-testid="next-step" aria-label="Next step" className={`space-y-2 rounded-2xl border-2 p-4 ${waiting ? "border-sky-400 bg-sky-50 text-sky-950 dark:bg-sky-950 dark:text-sky-50" : "border-accent bg-surface"}`}>
            <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{waiting ? "Waiting for the client" : "Next step"}</p>
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1 text-sm"><span className="block text-base font-semibold">{x.title}</span>{x.note}</span>
              {x.choice}
              {x.action}
              {waiting && edit && <Link href={`${here}dialog=link`} scroll={false} className="rounded-full border border-current px-4 py-2 text-sm font-semibold hover:opacity-80">Resend or change the link</Link>}
            </div>
            {x.below && <div>{x.below}</div>}
            <Link href={`/app/clients/${fileId}?tab=compliance#steps`} className="inline-block text-xs underline opacity-80">See all steps</Link>
          </section>
        );
      })()}

      {sp.mail === "failed" && (
        <p role="alert" className="max-w-3xl rounded-2xl border-2 border-amber-500 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100" data-testid="mail-failed">
          Client added, but the email with the verification link couldn&apos;t be sent. Try again in a few minutes: <Link href={`${here}dialog=link`} scroll={false} className="font-semibold underline">Send verification link</Link>.
        </p>
      )}
      {decided && (() => {
        const st = cf.file.status;
        const ok = st === "COMPLETE" || st === "SDD" || st === "EDD";
        const when = cf.file.decidedAt ? toIsoDate(cf.file.decidedAt) : null;
        const who = decidedBy ? ` by ${decidedBy}` : "";
        const ov = (cf.file.gateOverride as { reason?: string } | null)?.reason;
        const tone = ok ? "border-green-600 bg-green-50 text-green-900 dark:bg-green-950 dark:text-green-100" : st === "REFUSED" ? "border-red-600 bg-red-50 text-red-900 dark:bg-red-950 dark:text-red-100" : "border-border bg-surface text-foreground";
        const Icon = ok ? CheckCircle2 : XCircle;
        const what = ok ? "Client accepted" : st === "REFUSED" ? "Client refused" : "Relationship ended";
        return (
          <div role="status" data-testid="decision-banner" className={`flex max-w-3xl items-start gap-3 rounded-2xl border-2 px-4 py-3 ${tone}`}>
            <Icon className="mt-0.5 h-6 w-6 shrink-0" aria-hidden />
            <div className="text-sm">
              <p className="text-base font-semibold">{what}{st === "SDD" ? " · simplified checks" : st === "EDD" ? " · enhanced checks" : ""}</p>
              <p>Recorded{when ? ` on ${when}` : ""}{who}. The decision is locked and kept in the audit trail.</p>
              {ov && <p className="mt-1">Accepted with open items. Reason: {ov}</p>}
              {!ok && cf.file.decisionReason && <p className="mt-1">Reason: {cf.file.decisionReason}</p>}
              {!ok && hasCase && <p className="mt-1 font-medium">A suspicion was reported to the Compliance Officer. Don&apos;t tell the client (tipping-off is prohibited).</p>}
              {st === "REFUSED" && can(r, "client.accept") && (
                <details className="mt-2" data-testid="undo-refusal">
                  <summary className="cursor-pointer font-semibold underline">Undo refusal</summary>
                  <ActionForm action={reopenAction.bind(null, fileId)} className="mt-2 max-w-xl space-y-2">
                    <Field label="Why are you reopening this client?" name="reason" required />
                    <p className="text-muted">The client goes back to In progress. The refusal stays in the audit trail{hasCase ? " and the suspicion report is kept" : ""}.</p>
                    <Submit variant="secondary">Reopen client</Submit>
                  </ActionForm>
                </details>
              )}
            </div>
          </div>
        );
      })()}


      {(d.receivedFrom as { firm: string; sentAt: string; receivedAt: string; summary: string[] } | undefined) && (() => {
        const rf = d.receivedFrom as { firm: string; sentAt: string; receivedAt: string; summary: string[] };
        return (
          <details className="rounded-2xl border border-sky-300 bg-sky-50 p-4 text-sm text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-50" data-testid="received-from">
            <summary className="cursor-pointer font-medium">Received from {rf.firm} on {rf.receivedAt}. Review it before you accept the client: your firm is responsible for its own checks.</summary>
            <ul className="mt-2 list-disc pl-5">{rf.summary.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </details>
        );
      })()}

      <nav aria-label="Profile tabs" className="overflow-x-auto border-b border-border">
        <ul className="flex min-w-max gap-1">
          {TABS.filter((t) => !("entityOnly" in t) || cf.party.kind !== "NATURAL").map((t) => (
            <li key={t.id}>
              <Link href={t.id === "overview" ? `/app/clients/${fileId}` : `/app/clients/${fileId}?tab=${t.id}`} aria-current={tab === t.id ? "page" : undefined}
                className={`-mb-px inline-block border-b-2 px-3 py-2 text-sm ${tab === t.id ? "border-accent font-semibold text-foreground" : "border-transparent text-muted hover:text-foreground"}`}>
                {t.label}{t.id === "transactions" ? (flaggedTx ? ` (${flaggedTx} need review)` : ` (${transactions.length})`) : ""}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {(tab === "compliance" || tab === "overview") && belowLimit && (
        <section className="space-y-2 rounded-2xl border-2 border-green-500 bg-green-50 p-5 text-sm text-green-950 dark:bg-green-950 dark:text-green-100" data-testid="below-limit">
          <h2 className="text-base font-semibold">No checks needed yet</h2>
          <p>A one-off client: checks are only needed when a deal with them reaches €{EU_CORE.cdd.occasionalTransactionEUR.toLocaleString("en-IE")}. Log their transactions as usual; the app tells you when that happens. The client is checked against the sanctions lists every day for free.</p>
          {can(r, "client.edit") && (
            <details className="text-sm">
              <summary className="cursor-pointer underline">They became a regular client, or you want to check them anyway</summary>
              <div className="mt-2"><ActionButton action={startChecksAction.bind(null, fileId)}>Start the checks now</ActionButton></div>
            </details>
          )}
        </section>
      )}

      {riskRaised && (
        <section role="status" className="space-y-2 rounded-2xl border-2 border-red-500 bg-red-50 p-5 text-sm text-red-950 dark:bg-red-950 dark:text-red-100" data-testid="risk-raised">
          <h2 className="text-base font-semibold">The risk went up to high: enhanced checks needed</h2>
          <p>{cf.risk.factors.length ? `Why: ${cf.risk.factors.slice(0, 3).map((x) => x.label.toLowerCase()).join("; ")}. ` : ""}This isn&apos;t a new onboarding: answer the extra questions and get a manager&apos;s approval.</p>
          <Link href={`/app/clients/${fileId}?tab=compliance#edd`} className="inline-block rounded-full bg-brand px-4 py-2 font-semibold text-brand-ink hover:brightness-105">Do the enhanced checks</Link>
        </section>
      )}

      {tab === "compliance" && plan && (() => {
        const { steps, next, level } = plan;
        const natural = cf.party.kind === "NATURAL";
        const cardOf: Record<string, (() => React.ReactNode) | undefined> = {
          identity: natural ? () => idCard(true) : undefined, register: natural ? undefined : () => registerCard(true), owners: () => ownershipCard(true),
          details: () => clientDataCard(true), screening: () => screeningCard(true), risk: () => riskCard(true), edd: () => eddCard(true),
        };
        // Which step is open: the one asked for in the link (old tab links too), else the next one.
        const fromTab: Record<string, string> = { screening: "screening", risk: "risk", verification: natural ? "identity" : "register" };
        const asked = sp.step ?? (sp.met ? "identity" : fromTab[sp.tab ?? ""]);
        const openId = asked && steps.some((x) => x.id === asked) ? asked : decided ? null : next?.id ?? null;
        return (
          <section className="space-y-3 rounded-2xl border border-border bg-background p-5 shadow-[var(--shadow)]" id="steps" data-testid="compliance-steps" aria-label="Steps for this client">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Steps for this client</h2>
              <p className="text-sm"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${cf.risk.eddRequired ? "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-200" : "bg-sky-100 text-sky-900 dark:bg-sky-900/40 dark:text-sky-200"}`} data-testid="check-level">{level.name}</span></p>
            </div>
            <p className="text-sm text-muted">{level.why} The app works out what&apos;s needed; just follow the next step.</p>
            <ol className="space-y-2">
              {steps.map((x, i) => {
                const isNext = !decided && x === next;
                const body = cardOf[x.id]?.();
                const todo = x.state !== "done";
                return (
                  <li key={x.id} data-testid={`step-${x.id}`}>
                    {/* One open at a time: details with the same name close each other [18 Dec 2026]. */}
                    <details name="client-steps" open={openId === x.id} className={`group rounded-xl ${isNext ? "border-2 border-accent bg-surface" : "border border-border"} open:bg-background`}>
                      <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                        <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${x.state === "done" ? "bg-green-600 text-white" : x.state === "waiting" ? "bg-sky-500 text-white" : isNext ? "bg-accent text-white" : "bg-surface text-muted ring-1 ring-border"}`}>{x.state === "done" ? "✓" : i + 1}</span>
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold">{x.title}</span>
                          <span className="sr-only"> ({x.state === "done" ? "done" : x.state === "waiting" ? "waiting for the client" : "to do"})</span>
                          <span className={`block ${x.state === "done" ? "text-muted" : ""}`}>{x.note}</span>
                        </span>
                        <ChevronDown aria-hidden className="h-5 w-5 shrink-0 text-muted transition group-open:rotate-180" />
                      </summary>
                      <div className="space-y-4 border-t border-border px-3 py-4">
                        {todo && (x.choice || x.action) && <div className="flex flex-wrap items-center gap-2">{x.choice}{x.action}</div>}
                        {todo && x.below}
                        {x.extra && <div className="text-sm">{x.extra}</div>}
                        {body}
                        {!body && !(todo && (x.choice || x.action || x.below)) && !x.extra && <p className="text-sm text-muted">{x.note}</p>}
                      </div>
                    </details>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })()}

      {tab === "details" && (() => {
        // Check marks like the Compliance steps: what's done here and what's still needed [18 Dec 2026].
        const has = (id: string) => items.some((i) => i.id === id);
        const toCheck = cf.checks.filter((c) => !c.done && c.partyId !== cf.party.id).length;
        const company = cf.party.kind !== "NATURAL";
        const missing = [has("identification") && "details", has("purpose") && "purpose"].filter(Boolean) as string[];
        const rows: { id: string; title: string; done: boolean; note: string; href: string }[] = [
          { id: "data", title: company ? "Company details and purpose" : "Client details and purpose", done: !missing.length, note: missing.length ? `Missing: ${missing.join(" and ")}.` : "Recorded.", href: "#client-data" },
          ...(company ? [
            { id: "register", title: "Company register", done: cf.extracts.length > 0, note: cf.extracts.length ? "Checked." : "Check that the company exists and who runs it.", href: goTo("identity") },
            { id: "owners", title: "Directors and owners", done: !has("beneficial-owners"), note: has("beneficial-owners") ? "Record who owns or controls the company." : "Recorded.", href: "#ownership" },
            { id: "people", title: "Checks on directors and owners", done: !toCheck, note: toCheck ? `${toCheck} ${toCheck === 1 ? "person" : "people"} still to check.` : "Everyone checked.", href: "#ownership" },
          ] : []),
        ];
        return (
          <ol className="space-y-1 rounded-2xl border border-border bg-background p-4 shadow-[var(--shadow)]" data-testid="details-summary" aria-label="What's done on this tab">
            {rows.map((x) => (
              <li key={x.id} data-testid={`detail-${x.id}`}>
                <a href={x.href} className="flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm hover:bg-surface">
                  <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${x.done ? "bg-green-600 text-white" : "bg-amber-400 text-amber-950"}`}>{x.done ? "✓" : "!"}</span>
                  <span className="min-w-0 flex-1"><span className="font-semibold">{x.title}</span><span className="sr-only"> ({x.done ? "done" : "to do"})</span><span className={`block ${x.done ? "text-muted" : ""}`}>{x.note}</span></span>
                </a>
              </li>
            ))}
          </ol>
        );
      })()}

      {tab === "transactions" && (
        <section className="space-y-3 rounded-2xl border border-border bg-background p-5 shadow-[var(--shadow)]" data-testid="client-transactions">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Transactions</h2><Link href={`/app/transactions?client=${cf.party.id}`} className="text-sm text-accent underline">Open in Transaction Monitoring</Link></div>
          {transactions.length === 0 ? <p className="text-sm text-muted">No transactions recorded for this client.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {transactions.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span><span className="font-semibold">€{Number(t.amountEUR).toLocaleString("en-IE")}</span> <span className="text-muted">· {t.method} · {t.date.toISOString().slice(0, 10)}{t.deal && <> · <Link href={`/app/transactions?linked=${t.deal.id}`} className="hover:underline">Linked{t.deal.details ? `: ${t.deal.details}` : ""}</Link></>}</span>
                    {normalizeFlags(t.flags).length > 0 && <span className="block text-xs text-red-800 dark:text-red-300">{normalizeFlags(t.flags).map((f) => f.message).join(" ")}</span>}
                  </span>
                  <Chip tone={t.monitorStatus === "flagged" ? "red" : t.monitorStatus === "investigated" ? "amber" : t.monitorStatus === "cleared" ? "green" : "grey"}>{t.monitorStatus === "flagged" ? "Flagged" : t.monitorStatus === "investigated" ? "Investigated" : t.monitorStatus === "cleared" ? "Reviewed" : t.monitorStatus === "clear" ? "No flags" : "To review"}</Chip>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {hasCase && (
        <p role="note" className="rounded border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          Don&apos;t tell the client about any internal compliance review of this file.
        </p>
      )}

      {tab === "overview" && !belowLimit && (
          <section className="space-y-3" data-testid="todo-box" aria-label="What to do next">
            <h2 className="font-semibold">{decided ? "Nothing to do" : todo.length ? "What to do next" : "Ready to decide"}</h2>
            {!decided && todo.length === 0 && <p className="text-sm">Every check is complete. Accept or refuse the client with the buttons at the top.</p>}
            {decided && <p className="text-sm text-muted">{STATUS[cf.file.status]}.{cf.file.nextRefreshOn && cf.file.status !== "REFUSED" && cf.file.status !== "TERMINATED" ? ` Next review ${cf.file.nextRefreshOn.toISOString().slice(0, 10)}: the client gets a link to confirm their details automatically.` : ""}{cf.file.retentionUntil ? ` Records are deleted after ${cf.file.retentionUntil.toISOString().slice(0, 10)}.` : ""}</p>}
            {cf.file.source === "back-book" && cf.file.status === "OPEN" && (() => {
              const gaps = ((cf.file.remediation as { gaps?: { label: string }[] } | null)?.gaps ?? []).map((g) => g.label);
              return (
                <div className="rounded-2xl border border-border p-4 text-sm" data-testid="import-gaps">
                  <p className="font-semibold">Imported existing client: missing at import</p>
                  {gaps.length ? <ul className="ml-5 mt-1 list-disc space-y-0.5">{gaps.map((g) => <li key={g}>{g}</li>)}</ul> : <p className="text-muted">Nothing was missing. Review the file and accept the client.</p>}
                </div>
              );
            })()}
            {todo.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-2">
                {todo.map((t) => (
                  <li key={t.id} className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 text-sm ${t.waiting ? "border-accent bg-accent/10" : t.urgent ? "border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950 dark:text-red-50" : "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-50"}`}>
                    <p className="whitespace-pre-line">{t.text}</p>
                    {t.href && <Link href={t.href} className="self-start rounded-full border border-current px-3 py-1 font-semibold hover:opacity-80">{t.button}</Link>}
                  </li>
                ))}
              </ul>
            )}
          </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {clientDataCard()}

        {cf.bo && (
          ownershipCard()
        )}

        {cf.party.kind === "NATURAL" ? (
          idCard()
        ) : (
          registerCard()
        )}
        {screeningCard()}
      </div>

      {riskCard()}

      {(cf.risk.eddRequired || cf.state.isPep) && (
        eddCard()
      )}

      {documents.length > 0 && (
      <Card title="Files" id="files" hide={!show("files")}>
          <div className="space-y-2 text-sm">
              <ul>
                {documents.map((doc) => (
                  <li key={doc.id}>
                    {DOCUMENT_KINDS[doc.kind] ?? doc.kind}:{" "}
                    {doc.malwareScan === "clean" ? (
                      <a className="text-accent underline" href={`/api/files/${doc.id}`}>{doc.fileName}</a>
                    ) : (
                      <span>{doc.fileName} <span className="text-muted">({doc.malwareScan === "quarantined" ? "blocked by malware scan" : "waiting for malware scan"})</span></span>
                    )}
                    <span className="text-muted"> · {doc.uploadedBy.startsWith("portal") ? "from client" : "staff"} · {doc.uploadedAt.toISOString().slice(0, 10)}</span>
                  </li>
                ))}
              </ul>
          </div>
      </Card>
      )}

      {dialog === "link" && (
        <div role="dialog" aria-modal="true" aria-labelledby="link-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="link-dialog">
          <div className="mt-12 w-full max-w-xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="link-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">Verification link for the client</h2>
              <Link href={closeHref} scroll={false} aria-label="Close" className="rounded-full px-2 text-xl leading-none text-muted hover:text-foreground">×</Link>
            </div>
            <div className="space-y-3 text-sm">
              <p>The client gets an email with a private link to a short form. In it they:</p>
              <ul className="list-disc space-y-0.5 pl-5" data-testid="link-explainer">
                {cf.party.kind === "NATURAL" && diditEnabled() && <li>check their ID: photo of the ID document and a selfie</li>}
                <li>{cf.party.kind === "NATURAL" ? "fill in their details and the purpose of the relationship" : "fill in the company's details and the purpose of the relationship"}</li>
                {cf.party.kind !== "NATURAL" && <li>list the owners and directors</li>}
                <li>upload documents and sign a declaration</li>
              </ul>
              <p className="text-muted">What they send appears in this file. The link works for 14 days.</p>
              <p className="rounded-xl bg-surface px-3 py-2" data-testid="link-cost"><span className="font-semibold">Cost:</span> free for the client. {cf.party.kind === "NATURAL" && diditEnabled() ? <>Your firm pays {priceOf(pr?.idv)} only when the client starts the ID check. Everything else is free.</> : <>Free for your firm too.</>}</p>
            {links.length > 0 && (() => {
              const l = links[0];
              const live = (l.status === "SENT" || l.status === "OPENED") && l.expiresAt > new Date();
              const tone = l.status === "SUBMITTED" ? "bg-green-50 text-green-950 dark:bg-green-950 dark:text-green-100" : live ? "bg-sky-50 text-sky-950 dark:bg-sky-950 dark:text-sky-100" : "bg-surface";
              const what = l.status === "SUBMITTED" ? `Completed by the client${l.submittedAt ? ` on ${toIsoDate(l.submittedAt)}` : ""}` : live ? `Sent to ${l.sentTo} on ${toIsoDate(l.createdAt)}${l.status === "OPENED" ? ", opened" : ""}. Expires ${toIsoDate(l.expiresAt)}.` : l.status === "REVOKED" ? "The last link was withdrawn." : "The last link expired.";
              return (
                <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 ${tone}`} data-testid="link-status">
                  <span>{what}</span>
                  {edit && live && <ActionButton action={revokePortalLinkAction.bind(null, fileId, l.id)}>Withdraw</ActionButton>}
                </div>
              );
            })()}
            {!!(d.portalDeclaration as { signedName?: string } | undefined)?.signedName && (
              <p>Declaration signed by {(d.portalDeclaration as { signedName: string; signedAt: string }).signedName} on {(d.portalDeclaration as { signedAt: string }).signedAt.slice(0, 10)}.</p>
            )}
            {edit && (
              <ActionForm action={sendPortalLinkAction.bind(null, fileId)}>
                <Field label={activeLink ? "Send a new link (the current one stops working)" : "Client's email"} name="email" type="email" defaultValue={String(d.email ?? activeLink?.sentTo ?? "")} hint={cf.party.kind === "NATURAL" ? "The link works for 14 days." : "Send it to the company's representative. The link works for 14 days."} />
                <Submit variant="secondary">Send link</Submit>
              </ActionForm>
            )}
            </div>
          </div>
        </div>
      )}
      {dialog === "suspicion" && can(r, "case.raise") && (
        <div role="dialog" aria-modal="true" aria-labelledby="suspicion-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="suspicion-dialog">
          <div className="mt-12 w-full max-w-xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="suspicion-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">Report a suspicion to the Compliance Officer</h2>
              <Link href={closeHref} scroll={false} aria-label="Close" className="rounded-full px-2 text-xl leading-none text-muted hover:text-foreground">×</Link>
            </div>
            <RaiseSuspicion inline action={raiseSuspicionAction.bind(null, { partyIds: [cf.party.id], matterIds: [] })} />
          </div>
        </div>
      )}
      {dialog === "share" && (
        <div role="dialog" aria-modal="true" aria-labelledby="share-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="share-file">
          <div className="mt-12 w-full max-w-xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="share-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">Share with another firm</h2>
              <Link href={closeHref} scroll={false} aria-label="Close" className="rounded-full px-2 text-xl leading-none text-muted hover:text-foreground">×</Link>
            </div>
            {can(r, "approve.compliance") && (
            <div className="space-y-2 text-sm">
              <div className="flex items-start gap-2 text-muted"><p>Ask the other firm for its firm code (Clients → Shared Files).</p><Help>Sends a copy of this client&apos;s data, ownership structure, check summary and documents to another firm that uses AMLSync App. Nothing is shared until they import it, and you can withdraw it until then. Never share a file when the client is under an internal suspicion report: that could tip them off.</Help></div>
              <ActionForm action={shareClientAction.bind(null, fileId)}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Their firm code" name="code" required hint="e.g. ABCD-EFGH" autoComplete="off" />
                  <Field label="Why you are sharing it" name="legalBasis" required>
                    <select name="legalBasis" className={sel} aria-label="Why you are sharing it">{Object.entries(SHARE_BASES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  </Field>
                </div>
                <Field label="Note to the other firm" name="note" hint="Optional, e.g. why you are sending it." />
                <label className="flex items-start gap-2"><input type="checkbox" name="confirm" className="mt-1" /> <span>I confirm we may share this file on the basis above (for reliance: we have a written reliance agreement with this firm), and the client is not the subject of a suspicion report.</span></label>
                <Submit variant="secondary">Send the file</Submit>
              </ActionForm>
            </div>
            )}
          </div>
        </div>
      )}
      {dialog === "scope" && (
        <div role="dialog" aria-modal="true" aria-labelledby="scope-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="scope-dialog">
          <div className="mt-12 w-full max-w-xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="scope-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">Identification only</h2>
              <Link href={closeHref} scroll={false} aria-label="Close" className="rounded-full px-2 text-xl leading-none text-muted hover:text-foreground">×</Link>
            </div>
            <div className="space-y-3">
          {cf.file.scope === "identification-only" ? (
            <p className="text-sm">
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Identification only</span>{" "}
              {SCOPE_REASONS[cf.file.scopeReason ?? ""]?.label ?? "Outside the scope of the AML rules"}{cf.file.scopeNote ? `: ${cf.file.scopeNote}` : ""}. Identification and sanctions screening still apply.
            </p>
          ) : (
            <p className="text-sm text-muted">This client gets the normal checks: standard or enhanced, set by the risk level.</p>
          )}
          {cf.file.scope === "identification-only" && can(r, "client.edit") && (
            <ActionForm action={setScopeAction.bind(null, fileId)}>
              <input type="hidden" name="scope" value="full" />
              <Submit variant="secondary">Stop identification only</Submit>
            </ActionForm>
          )}
          {cf.file.scope !== "identification-only" && !decided && can(r, "gate.override") && (
            <ActionForm action={setScopeAction.bind(null, fileId)} className="space-y-3">
                <input type="hidden" name="scope" value="identification-only" />
                <Field label="Why the service is outside the scope of the AML rules" name="scopeReason" required>
                  <select name="scopeReason" defaultValue="" className="w-full rounded border border-border bg-background px-3 py-2 text-sm" aria-label="Reason">
                    <option value="" disabled>Choose…</option>
                    {scopeReasonsFor(s.firm.sectors ?? []).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </Field>
                <Field label="Details" name="scopeNote" hint="Required for “Other”. Recorded in the file." />
                <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="oneOff" className="mt-1" /> <span>For the one-off transaction reason: this is a single occasional transaction, and we have no ongoing relationship with this client.</span></label>
                <Submit variant="secondary">Record as identification only</Submit>
              </ActionForm>
          )}
            </div>
          </div>
        </div>
      )}

      {canDecide && decide && (
        <div role="dialog" aria-modal="true" aria-labelledby="decide-title" className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-black/40 p-4" data-testid="decision">
          <div className="mt-12 w-full max-w-xl space-y-4 rounded-2xl border border-border bg-background p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h2 id="decide-title" className="font-[family-name:var(--font-heading)] text-xl font-bold">{decide === "accept" ? "Accept the client" : "Refuse the client"}</h2>
              <Link href={closeHref} scroll={false} aria-label="Close" className="rounded-full px-2 text-xl leading-none text-muted hover:text-foreground">×</Link>
            </div>
            {decide === "accept" ? (
              <ActionForm action={acceptAction.bind(null, fileId)} className="space-y-3">
                {items.length > 0 && <p className="text-sm text-muted">Still open: {items.map((i) => i.message).join(" ")}</p>}
                {cf.risk.sddEligible && !cf.verifications.length && (
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="sdd" className="mt-1" /> Low risk: accept now and finish the ID check within 60 days
                  </label>
                )}
                {can(r, "gate.override") && items.length > 0 && (
                  <Field label="Reason to accept with open items (Compliance Officer only)" name="overrideReason" hint="Sanctions, anonymity and bearer shares can never be overridden." />
                )}
                <p className="text-sm text-muted">You can start work for the client. The decision is recorded and can&apos;t be changed.</p>
                <Submit>Accept client</Submit>
              </ActionForm>
            ) : (
              <ActionForm action={endAction.bind(null, fileId)} className="space-y-3">
                <input type="hidden" name="kind" value="REFUSED" />
                <Field label="Reason" name="reason" required />
                <fieldset className="space-y-1 text-sm">
                  <legend className="font-medium">Is there a suspicion of money laundering or terrorist financing?</legend>
                  <label className="flex items-center gap-2"><input type="radio" name="suspicion" value="none" /> No: record the assessment</label>
                  <label className="flex items-center gap-2"><input type="radio" name="suspicion" value="raise" /> Yes: report internally to the Compliance Officer</label>
                </fieldset>
                <p className="text-sm text-muted">The file is closed and kept for the retention period. The decision can&apos;t be changed.</p>
                <Submit variant="danger">Refuse client</Submit>
              </ActionForm>
            )}
          </div>
        </div>
      )}

      {decided && cf.file.status !== "REFUSED" && cf.file.status !== "TERMINATED" && can(r, "client.accept") && (
        <Card title="Client review" hide={!show("refresh")}>
          <div className="flex items-start gap-2 text-sm text-muted"><p>Due {cf.file.nextRefreshOn?.toISOString().slice(0, 10) ?? "—"}.</p><Help>30 days before, the client automatically gets a link to confirm nothing changed, and screening re-runs in the background. You can also mark it refreshed now after updating the file.</Help></div>
          <ActionButton action={markRefreshedAction.bind(null, fileId)}>Mark as reviewed</ActionButton>
        </Card>
      )}

      {decided && cf.file.status !== "REFUSED" && cf.file.status !== "TERMINATED" && can(r, "client.accept") && (
        <Card title="End the relationship" hide={!show("end")}>
          <ActionForm action={endAction.bind(null, fileId)} className="max-w-xl space-y-3">
            <input type="hidden" name="kind" value="TERMINATED" />
            <Field label="Reason" name="reason" required hint="e.g. engagement ended, or the client checks could no longer be kept up to date." />
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Is there a suspicion?</legend>
              <label className="flex items-center gap-2"><input type="radio" name="suspicion" value="none" /> No</label>
              <label className="flex items-center gap-2"><input type="radio" name="suspicion" value="raise" /> Yes — report internally</label>
            </fieldset>
            <Submit variant="danger">End relationship</Submit>
          </ActionForm>
        </Card>
      )}

      {tab === "details" && !deleteBlocked && can(r, "client.accept") && (
        <details className="max-w-xl text-sm" data-testid="delete-client">
          <summary className="cursor-pointer text-muted underline">Added this client by mistake?</summary>
          <ActionForm action={deleteClientByMistakeAction.bind(null, fileId)} className="mt-2 space-y-2 rounded-xl border border-red-300 p-3">
            <p className="text-muted">This deletes the client and everything added for them. Only possible before you decide on the client. The deletion and your reason are kept in the audit trail.</p>
            <Field label="Reason" name="reason" required hint="e.g. duplicate, or wrong person" />
            <Submit variant="danger">Delete client</Submit>
          </ActionForm>
        </details>
      )}

      {tab === "compliance" && (
        <section className="space-y-3 rounded-2xl border border-border bg-background p-5 shadow-[var(--shadow)]" data-testid="risk-history">
          <details><summary className="cursor-pointer font-semibold">Risk assessment history ({riskHistory.length})</summary><div className="mt-3">
          {riskHistory.length === 0 ? <p className="text-sm text-muted">No assessments yet.</p> : (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {riskHistory.map((ra) => (
                <li key={ra.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="flex items-center gap-2"><RiskChip level={ra.final} /><span className="text-muted">score {ra.score}{ra.overrideReason ? ` · changed from ${ra.calculated.toLowerCase()}: ${ra.overrideReason}` : ""}</span></span>
                  <span className="flex items-center gap-3 text-muted">{ra.createdAt.toISOString().slice(0, 16).replace("T", " ")}<a href={`/api/risk-report/${ra.id}`} className="text-accent underline">Download PDF<span className="sr-only"> of the risk assessment of {ra.createdAt.toISOString().slice(0, 10)}</span></a></span>
                </li>
              ))}
            </ul>
          )}
          </div></details>
        </section>
      )}



      {approvals.length > 0 && (
        <Card title="Decisions and approvals" hide={!show("approvals")}>
          <ul className="text-sm">
            {approvals.map((a) => (
              <li key={a.id}>
                {a.createdAt.toISOString().slice(0, 16).replace("T", " ")} · {a.objectType.replace("CddFile:", "")} · {a.user.name} ({a.role.toLowerCase().replace("_", " ")})
                {a.reason ? ` — ${a.reason}` : ""}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {tab === "compliance" && (
        <p className="flex flex-wrap gap-4 text-sm" data-testid="file-links">
          {can(r, "approve.compliance") && <a className="text-accent underline" href={`/api/supervisor-file/client/${fileId}`}>Download client file</a>}
          {can(r, "approve.compliance") && !hasCase && <a className="text-accent underline" href={`/api/explain/${fileId}`}>Explanation of the decision for the client</a>}
        </p>
      )}
    </div>
  );
}
