/**
 * People who have set up their login (accepted the invitation: password set, email confirmed).
 * Only they get training, reminders and summary emails, and only they count in training duties [29 Dec 2026].
 */
export const CAN_LOG_IN = { deactivatedAt: null, emailVerifiedAt: { not: null }, passwordHash: { not: null } } as const;
