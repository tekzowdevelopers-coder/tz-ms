/**
 * End-to-end check of Phase 7 (login lockout, forced password change, session invalidation,
 * audit log, security headers, Excel exports). Uses the real login form (no-JS form post).
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates staff logins tagged "E2E".
 *   npx tsx --env-file=.env scripts/e2e-phase7.ts
 */
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE, passwordVersion, signSession } from "../lib/auth/token";

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
let failures = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(JSON.stringify(detail)).slice(0, 400)}`}`);
}

/** Submits a page's form the way a browser without JavaScript would (React's progressive-enhancement fields). */
async function submitForm(path: string, fields: Record<string, string>, cookie = "", formIndex = 0) {
  const page = await fetch(BASE + path, { headers: { cookie }, redirect: "manual" });
  const html = await page.text();
  const forms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)];
  const form = forms[formIndex]?.[1] ?? "";
  const fd = new FormData();
  for (const m of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = /name="([^"]+)"/.exec(m[0])?.[1];
    const value = /value="([^"]*)"/.exec(m[0])?.[1] ?? "";
    if (name) fd.append(name, value.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  }
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await fetch(BASE + path, { method: "POST", body: fd, headers: { cookie, origin: BASE }, redirect: "manual" });
  const setCookie = res.headers.get("set-cookie") ?? "";
  const session = new RegExp(`${SESSION_COOKIE}=([^;]+)`).exec(setCookie)?.[1];
  return { status: res.status, text: await res.text(), location: res.headers.get("location") ?? res.headers.get("x-action-redirect") ?? "", session };
}
const login = (email: string, password: string) => submitForm("/login", { email, password });

async function main() {
  const stamp = Date.now().toString().slice(-6);
  const rrnBranch = await prisma.branch.findFirstOrThrow({ where: { branchCode: "RRN" } });
  const hsrBranch = await prisma.branch.findFirstOrThrow({ where: { branchCode: "HSR" } }).catch(() => prisma.branch.findFirstOrThrow({ where: { NOT: { branchCode: "RRN" } } }));
  const email = `e2e.security.${stamp}@example.com`;
  const temp = "TempPass123x";
  const user = await prisma.user.create({
    data: {
      fullName: "E2E Security Tester", email, passwordHash: await bcrypt.hash(temp, 12), mustChangePassword: true,
      branchRoles: { create: { branchId: rrnBranch.id, role: "ACCOUNTANT" } },
    },
  });

  // ── Headers ──
  const head = await fetch(`${BASE}/login`);
  check("Security headers are sent", head.headers.get("x-frame-options") === "DENY" && head.headers.get("x-content-type-options") === "nosniff" && (head.headers.get("content-security-policy") ?? "").includes("frame-ancestors 'none'") && !head.headers.get("x-powered-by"), Object.fromEntries(head.headers));

  // ── Login and forced password change ──
  const wrong = await login(email, "nope-nope-1");
  check("Wrong password is refused with a generic message", wrong.text.includes("Incorrect email or password") && !wrong.session, wrong.status);
  const ok = await login(email, temp);
  check("Correct password signs in", !!ok.session, { status: ok.status, location: ok.location });
  const afterLogin = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  check("Successful sign-in resets the failure count and records last sign-in", afterLogin.failedLoginCount === 0 && !!afterLogin.lastLoginAt, afterLogin);
  const loginAudit = await prisma.auditLog.findFirst({ where: { entityId: user.id, action: "LOGIN" } });
  check("Sign-in is written to the audit log", !!loginAudit);
  const cookie = `${SESSION_COOKIE}=${ok.session}`;
  const dash = await fetch(`${BASE}/admin/dashboard`, { headers: { cookie }, redirect: "manual" });
  const dashHtml = await dash.text();
  check("Temporary password forces the account page", (dash.headers.get("location") ?? "").includes("/account") || dashHtml.includes("/account?required=1"), { status: dash.status, loc: dash.headers.get("location") });

  const mismatch = await submitForm("/account", { currentPassword: temp, newPassword: "BetterPass2026", confirmPassword: "BetterPass2027" }, cookie, 1);
  check("Mismatched confirmation is refused", mismatch.text.includes("match"), mismatch.status);
  const weak = await submitForm("/account", { currentPassword: temp, newPassword: "short1", confirmPassword: "short1" }, cookie, 1);
  check("Short password is refused", weak.text.includes("at least 10"), weak.status);
  const badCurrent = await submitForm("/account", { currentPassword: "WrongCurrent9", newPassword: "BetterPass2026", confirmPassword: "BetterPass2026" }, cookie, 1);
  check("Wrong current password is refused", badCurrent.text.includes("current password"), badCurrent.status);
  const changed = await submitForm("/account", { currentPassword: temp, newPassword: "BetterPass2026", confirmPassword: "BetterPass2026" }, cookie, 1);
  const afterChange = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  check("Password change clears the temporary flag and issues a new session", !afterChange.mustChangePassword && !!changed.session && changed.session !== ok.session, { status: changed.status, flag: afterChange.mustChangePassword });
  const oldSession = await fetch(`${BASE}/api/notifications`, { headers: { cookie } });
  check("The old session stops working after the change", oldSession.status === 401, oldSession.status);
  const newSession = await fetch(`${BASE}/api/notifications`, { headers: { cookie: `${SESSION_COOKIE}=${changed.session}` } });
  check("The new session works", newSession.status === 200, newSession.status);
  const dash2 = await fetch(`${BASE}/admin/dashboard`, { headers: { cookie: `${SESSION_COOKIE}=${changed.session}` }, redirect: "manual" });
  check("Dashboard opens after the change", dash2.status === 200, dash2.status);
  const oldPw = await login(email, temp);
  check("The temporary password no longer works", !oldPw.session, oldPw.status);

  // ── Lockout ── (oldPw above was failure 1)
  for (let i = 0; i < 3; i++) await login(email, `wrong-${i}-xx1`);
  const fifth = await login(email, "wrong-final-x1");
  check("Fifth wrong password locks the account", fifth.text.includes("Too many failed attempts"), fifth.status);
  const lockedRow = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  check("Lock is stored for 15 minutes", !!lockedRow.lockedUntil && lockedRow.lockedUntil.getTime() - Date.now() > 14 * 60_000, lockedRow.lockedUntil);
  const rightWhileLocked = await login(email, "BetterPass2026");
  check("Even the right password is refused while locked", !rightWhileLocked.session && rightWhileLocked.text.includes("Too many failed attempts"), rightWhileLocked.status);
  const lockAudit = await prisma.auditLog.count({ where: { entityId: user.id, action: "ACCOUNT_LOCKED" } });
  check("Lock is written to the audit log once", lockAudit === 1, lockAudit);
  // Lock expiry: the next wrong attempt starts a fresh count instead of re-locking at once.
  await prisma.user.update({ where: { id: user.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
  const afterExpiry = await login(email, "wrong-after-x1");
  const expiredRow = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  check("After the lock expires, one mistake doesn't re-lock", afterExpiry.text.includes("Incorrect email or password") && expiredRow.failedLoginCount === 1 && !expiredRow.lockedUntil, expiredRow);
  const back = await login(email, "BetterPass2026");
  check("Correct password works again after the lock expires", !!back.session, back.status);

  // ── Admin reset signs the user out ──
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: "rrnagar.admin@stemhub.local" } });
  const adminCookie = `${SESSION_COOKIE}=${await signSession({ userId: admin.id, pwv: await passwordVersion(admin.passwordHash) })}`;
  const reset = await fetch(`${BASE}/api/staff`, { method: "PATCH", headers: { cookie: adminCookie, "content-type": "application/json" }, body: JSON.stringify({ userId: user.id, action: "RESET_PASSWORD" }) });
  if (reset.status === 405 || reset.status === 404) {
    // No reset API: reset the way the staff page does (new hash + temporary flag).
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash("AdminReset123", 12), mustChangePassword: true } });
  }
  const afterReset = await fetch(`${BASE}/api/notifications`, { headers: { cookie: `${SESSION_COOKIE}=${back.session}` } });
  check("A password reset signs out existing sessions", afterReset.status === 401, { reset: reset.status, after: afterReset.status });
  const forged = await fetch(`${BASE}/api/notifications`, { headers: { cookie: `${SESSION_COOKIE}=${await signSession({ userId: admin.id })}` } });
  check("A token without the password fingerprint is refused", forged.status === 401, forged.status);

  // ── Audit log page ──
  const auditPage = await fetch(`${BASE}/admin/audit`, { headers: { cookie: adminCookie } });
  const auditHtml = await auditPage.text();
  check("Branch admin opens the audit log", auditPage.status === 200 && auditHtml.includes("Audit log"), auditPage.status);
  const filtered = await fetch(`${BASE}/admin/audit?action=VOID`, { headers: { cookie: adminCookie } });
  check("Audit log filters by action", filtered.status === 200 && (await filtered.text()).includes("Void"), filtered.status);
  const hsrAdmin = await prisma.user.findUniqueOrThrow({ where: { email: "hosur.admin@stemhub.local" } });
  const hsrCookie = `${SESSION_COOKIE}=${await signSession({ userId: hsrAdmin.id, pwv: await passwordVersion(hsrAdmin.passwordHash) })}`;
  const rrnEntry = await prisma.auditLog.findFirst({ where: { branchId: rrnBranch.id, reason: { not: null } }, orderBy: { createdAt: "desc" } });
  const hsrAudit = await (await fetch(`${BASE}/admin/audit?q=${encodeURIComponent(rrnEntry?.reason ?? "zzz")}`, { headers: { cookie: hsrCookie } })).text();
  check("Hosur admin doesn't see RR Nagar audit entries", !!rrnEntry && hsrBranch.id !== rrnBranch.id && hsrAudit.includes("No entries match"), rrnEntry?.reason);
  const acc = await prisma.user.findUniqueOrThrow({ where: { email: "accounts@stemhub.local" } });
  const accCookie = `${SESSION_COOKIE}=${await signSession({ userId: acc.id, pwv: await passwordVersion(acc.passwordHash) })}`;
  const accAudit = await (await fetch(`${BASE}/admin/audit`, { headers: { cookie: accCookie } })).text();
  check("Accountant cannot view the audit log", accAudit.includes("Only branch admins"));

  // ── Exports ──
  const xlsx = await fetch(`${BASE}/api/exports/students?branchId=${rrnBranch.id}`, { headers: { cookie: accCookie } });
  check("Students Excel downloads", xlsx.status === 200 && (xlsx.headers.get("content-type") ?? "").includes("spreadsheetml") && (await xlsx.arrayBuffer()).byteLength > 4000, xlsx.status);
  const ins = await prisma.user.findUniqueOrThrow({ where: { email: "instructor.rrn@stemhub.local" } });
  const insCookie = `${SESSION_COOKIE}=${await signSession({ userId: ins.id, pwv: await passwordVersion(ins.passwordHash) })}`;
  const insX = await fetch(`${BASE}/api/exports/students`, { headers: { cookie: insCookie } });
  check("Instructor cannot export students", insX.status === 403, insX.status);
  const anon = await fetch(`${BASE}/api/exports/students`);
  check("Anonymous export is refused", anon.status === 401, anon.status);

  await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
  console.log(failures ? `\n${failures} check(s) failed` : "\nAll Phase 7 checks passed");
}

main()
  .catch((e) => { console.error(e); failures++; })
  .finally(async () => { await prisma.$disconnect(); process.exit(failures ? 1 : 0); });
