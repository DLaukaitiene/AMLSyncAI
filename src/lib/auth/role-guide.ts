import { can, type Action, type AppRole } from "./permissions";

/** What each role can do, in plain words, worked out from the permission matrix (one source of truth). */
export const CAPABILITIES: { label: string; action: Action }[] = [
  { label: "See clients, cases and the Compliance Calendar", action: "client.view" },
  { label: "Add and edit clients, cases and transactions", action: "client.edit" },
  { label: "Accept a client once the checks are done", action: "client.accept" },
  { label: "Report a suspicion to the Compliance Officer", action: "case.raise" },
  { label: "See and handle suspicion reports", action: "case.view" },
  { label: "Change a client's risk level or accept a client with checks missing (with a reason)", action: "risk.override" },
  { label: "Approve the AML Program and Business Risk Assessment, change compliance settings and see billing", action: "approve.compliance" },
  { label: "Change the Country Profile", action: "countryProfile.edit" },
  { label: "Invite and remove team members and change their roles", action: "team.invite" },
  { label: "See the audit trail and security log", action: "securityLog.view" },
  { label: "Delete records when they're due, or keep them on hold", action: "records.purge" },
  { label: "Senior management approval for high-risk clients", action: "approve.management" },
];

export const ROLE_ORDER: AppRole[] = ["OWNER", "COMPLIANCE_MANAGER", "COMPLIANCE_OFFICER", "STAFF", "EXTERNAL_REVIEWER"];

/** The capabilities a set of roles has, and the ones it doesn't. */
export function capabilitiesOf(roles: readonly AppRole[]) {
  return { can: CAPABILITIES.filter((c) => can(roles, c.action)), cannot: CAPABILITIES.filter((c) => !can(roles, c.action)) };
}

/** Role choices when changing a member's role. Owner, Compliance Manager and Compliance Officer are separate roles one person can combine (as at sign-up) [11 Dec 2026]. */
export const ROLE_CHOICES: [string, AppRole[]][] = [
  ["OWNER+COMPLIANCE_MANAGER+COMPLIANCE_OFFICER", ["OWNER", "COMPLIANCE_MANAGER", "COMPLIANCE_OFFICER"]],
  ["OWNER+COMPLIANCE_MANAGER", ["OWNER", "COMPLIANCE_MANAGER"]],
  ["OWNER", ["OWNER"]],
  ["COMPLIANCE_MANAGER+COMPLIANCE_OFFICER", ["COMPLIANCE_MANAGER", "COMPLIANCE_OFFICER"]],
  ["COMPLIANCE_MANAGER", ["COMPLIANCE_MANAGER"]],
  ["COMPLIANCE_OFFICER", ["COMPLIANCE_OFFICER"]],
  ["STAFF", ["STAFF"]],
  ["EXTERNAL_REVIEWER", ["EXTERNAL_REVIEWER"]],
];

/** Roles offered when inviting someone. */
export const INVITE_ROLES: AppRole[] = ["OWNER", "COMPLIANCE_MANAGER", "COMPLIANCE_OFFICER", "STAFF", "EXTERNAL_REVIEWER"];
