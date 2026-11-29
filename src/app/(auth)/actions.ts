"use server";

import { redirect } from "next/navigation";
import type { ActionState } from "@/components/form";
import {
  acceptInvitation,
  completeTotpEnrollment,
  confirmSignup,
  newDeviceCheck,
  passwordLogin,
  requestPasswordReset,
  resetPassword,
  signupSchema,
  startSignup,
  verifySecondFactor,
  requestSelfRecovery,
} from "@/lib/server/auth/flows";
import { createSession, destroySession, getSession, markMfa, requestMeta } from "@/lib/server/session";
import { formToObject, isBot, safeNext, zodErrors } from "@/lib/server/form";
import { securityEvent } from "@/lib/server/audit";
import { checkPow, POW_FAILED } from "@/lib/server/pow";
import { EMAIL_FAILED, EmailDeliveryError } from "@/lib/server/email";
import { mfaSkipped } from "@/lib/server/auth/mfa-skip";

export async function signupAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { ip, userAgent } = await requestMeta();
  if (isBot(fd)) {
    await securityEvent({ kind: "bot-block", ip, userAgent, details: { endpoint: "signup" } });
    redirect("/signup/sent");
  }
  if (!(await checkPow(fd, "signup", ip, userAgent))) return { error: POW_FAILED };
  const parsed = signupSchema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrors(parsed.error);
  let r: Awaited<ReturnType<typeof startSignup>>;
  try {
    r = await startSignup(parsed.data, ip);
  } catch (e) {
    if (e instanceof EmailDeliveryError) return { error: EMAIL_FAILED };
    throw e;
  }
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  redirect("/signup/sent");
}

export async function confirmAction(token: string): Promise<ActionState> {
  const r = await confirmSignup(token);
  if (!r.ok) return { error: r.error };
  if (mfaSkipped()) {
    await createSession(r.user, "ACTIVE", new Date());
    redirect("/app");
  }
  await createSession(r.user, "MFA_SETUP");
  redirect("/mfa/setup");
}

export async function loginAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { ip, userAgent } = await requestMeta();
  if (isBot(fd)) return { error: "Email or password is incorrect." };
  if (!(await checkPow(fd, "login", ip, userAgent))) return { error: POW_FAILED };
  const r = await passwordLogin(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""), ip, userAgent);
  if (!r.ok) return { error: r.error };
  if (mfaSkipped()) {
    // Test site: no two-factor step.
    await createSession(r.user, "ACTIVE", new Date());
    await securityEvent({ firmId: r.user.firmId, userId: r.user.id, kind: "login", ip, userAgent, details: { mfa: "skipped (test site)" } });
    await newDeviceCheck(r.user.id, ip, userAgent);
    redirect(safeNext(fd.get("next")));
  }
  await createSession(r.user, r.user.mfaEnrolled ? "MFA_PENDING" : "MFA_SETUP");
  const next = safeNext(fd.get("next"), "");
  redirect(r.user.mfaEnrolled ? `/login/mfa${next ? `?next=${encodeURIComponent(next)}` : ""}` : "/mfa/setup");
}

export async function mfaAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await getSession();
  if (!s || s.stage !== "MFA_PENDING") redirect("/login");
  const ok = await verifySecondFactor(s.user.id, s.sessionId, String(fd.get("code") ?? ""));
  if (!ok) return { error: "That code is not correct." };
  await markMfa(s.sessionId, true);
  const { ip, userAgent } = await requestMeta();
  await securityEvent({ firmId: s.user.firmId, userId: s.user.id, kind: "login", ip, userAgent });
  await newDeviceCheck(s.user.id, ip, userAgent);
  redirect(safeNext(fd.get("next")));
}

export async function enrollTotpAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await getSession();
  if (!s || s.stage !== "MFA_SETUP") redirect("/login");
  const r = await completeTotpEnrollment(s.user.id, String(fd.get("code") ?? ""));
  if (!r.ok) return { error: r.error };
  await markMfa(s.sessionId, true);
  const { ip, userAgent } = await requestMeta();
  await securityEvent({ firmId: s.user.firmId, userId: s.user.id, kind: "login", ip, userAgent });
  return { data: { recoveryCodes: r.recoveryCodes } };
}

export async function reauthAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const s = await getSession();
  if (!s || s.stage !== "ACTIVE") redirect("/login");
  const ok = await verifySecondFactor(s.user.id, s.sessionId, String(fd.get("code") ?? ""));
  if (!ok) return { error: "That code is not correct." };
  await markMfa(s.sessionId, false);
  redirect(safeNext(fd.get("next")));
}

export async function acceptInviteAction(token: string, _: ActionState, fd: FormData): Promise<ActionState> {
  if (isBot(fd)) return { error: "This invitation is invalid or has expired." };
  const { ip: invIp } = await requestMeta();
  if (!(await checkPow(fd, "invite", invIp))) return { error: POW_FAILED };
  const r = await acceptInvitation(token, String(fd.get("password") ?? ""));
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  if (mfaSkipped()) {
    await createSession(r.user, "ACTIVE", new Date());
    redirect("/app");
  }
  await createSession(r.user, "MFA_SETUP");
  redirect("/mfa/setup");
}

export async function forgotAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { ip } = await requestMeta();
  if (!(await checkPow(fd, "reset", ip))) return { error: POW_FAILED };
  if (!isBot(fd)) {
    try {
      await requestPasswordReset(String(fd.get("email") ?? ""), ip);
    } catch (e) {
      if (e instanceof EmailDeliveryError) return { error: EMAIL_FAILED };
      throw e;
    }
  }
  return { message: "If an account exists for this email, we've sent a link to reset the password." };
}

export async function resetAction(token: string, _: ActionState, fd: FormData): Promise<ActionState> {
  const r = await resetPassword(token, String(fd.get("password") ?? ""));
  if (!r.ok) return { error: r.error, fieldErrors: r.fieldErrors };
  redirect("/login?reset=1");
}

export async function logoutAction() {
  const s = await getSession();
  if (s) await securityEvent({ firmId: s.user.firmId, userId: s.user.id, kind: "logout" });
  await destroySession();
  redirect("/login");
}

export async function recoverAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const { ip } = await requestMeta();
  if (!(await checkPow(fd, "recover", ip))) return { error: POW_FAILED };
  if (!isBot(fd)) {
    try {
      await requestSelfRecovery(String(fd.get("email") ?? ""), String(fd.get("password") ?? ""), ip);
    } catch (e) {
      if (e instanceof EmailDeliveryError) return { error: EMAIL_FAILED };
      throw e;
    }
  }
  return { message: "If the details are correct, we've emailed the next steps. For your security, two-factor can be set up again only after 72 hours, and the firm's Owner is notified." };
}
