import "server-only";

/**
 * Test-site only: skip two-factor (TOTP) at sign-up, login, invitations and step-up.
 *
 * Needs SKIP_MFA=1 AND an APP_URL on a test host (testapp2.amlsync.com or localhost).
 * It can never switch on for the live app: app.amlsync.com is not on the list, so the
 * code is safe to merge from `staging` into `main`.
 */
const TEST_HOSTS = new Set(["testapp2.amlsync.com", "localhost", "127.0.0.1"]);

export function mfaSkipped(): boolean {
  if (process.env.SKIP_MFA !== "1") return false;
  try {
    return TEST_HOSTS.has(new URL(process.env.APP_URL ?? "").hostname);
  } catch {
    return false;
  }
}
