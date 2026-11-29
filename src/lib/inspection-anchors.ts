/** Anchors on /app/inspection-pack, used by the "Included in your Inspection pack" links. */
export const REGISTER_ANCHOR: Record<string, string> = {
  clients: "clients", risk: "client-risk", verifications: "identity-verification", screening: "screening", transactions: "transactions",
  matters: "cases", suspicious: "suspicions", training: "staff-training", audit: "audit-trail",
};
export const inspectionHref = (anchor = "download") => `/app/inspection-pack#${anchor}`;
