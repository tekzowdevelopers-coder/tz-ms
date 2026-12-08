/**
 * End-to-end check of Phase 6 (expenses, finance reports, Excel export, notifications, daily reminders).
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates records tagged "E2E".
 *   npx tsx --env-file=.env scripts/e2e-phase6.ts
 */
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE, passwordVersion, signSession } from "../lib/auth/token";

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
let failures = 0;

async function asId(userId: string) {
  const cookie = `${SESSION_COOKIE}=${await signSession({ userId, pwv: await passwordVersion((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash) })}`;
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE + path, { method, redirect: "manual", headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const type = res.headers.get("content-type") ?? "";
    const isText = type.includes("json") || type.includes("html");
    const text = isText ? await res.text() : "";
    const bytes = isText ? 0 : (await res.arrayBuffer()).byteLength;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test responses are loosely typed
    let json: { data?: any; error?: string } = {};
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, type, bytes, disposition: res.headers.get("content-disposition") ?? "" };
  };
}
const as = async (email: string) => asId((await prisma.user.findUniqueOrThrow({ where: { email } })).id);
function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(JSON.stringify(detail)).slice(0, 400)}`}`);
}
const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

async function main() {
  const rrn = await as("rrnagar.admin@stemhub.local");
  const hsr = await as("hosur.admin@stemhub.local");
  const acc = await as("accounts@stemhub.local");
  const sup = await as("superadmin@stemhub.local");
  const ins = await as("instructor.rrn@stemhub.local");
  const accUser = await prisma.user.findUniqueOrThrow({ where: { email: "accounts@stemhub.local" } });
  const rrnUser = await prisma.user.findUniqueOrThrow({ where: { email: "rrnagar.admin@stemhub.local" } });
  const branches = Object.fromEntries((await prisma.branch.findMany()).map((b) => [b.branchCode, b.id]));
  const category = await prisma.expenseCategory.findFirstOrThrow({ where: { isActive: true } });
  const today = istToday();
  const month = `${today.slice(0, 8)}01`;

  // Baseline report before anything is added.
  const before = await rrn("GET", `/api/reports?from=${month}&to=${today}&branchId=${branches.RRN}`);
  check("Report API answers for the branch admin", before.status === 200 && before.json.data?.totals, before.json);
  const base = before.json.data.totals;

  // ── Expenses ──
  const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  const bad = await acc("POST", "/api/expenses", { branchId: branches.RRN, categoryId: category.id, description: "E2E future", amount: "100", expenseDate: future });
  check("Future-dated expense is refused", bad.status === 422 || bad.status === 400, bad.json);
  const zero = await acc("POST", "/api/expenses", { branchId: branches.RRN, categoryId: category.id, description: "E2E zero", amount: "0", expenseDate: today });
  check("Zero expense is refused", zero.status === 422 || zero.status === 400, zero.json);
  const noRole = await ins("POST", "/api/expenses", { branchId: branches.RRN, categoryId: category.id, description: "E2E instructor", amount: "10", expenseDate: today });
  check("Instructor cannot record expenses", noRole.status === 403, noRole.status);

  const pending = await acc("POST", "/api/expenses", { branchId: branches.RRN, categoryId: category.id, description: "E2E kit purchase", amount: "1250.50", expenseDate: today, vendorName: "E2E Vendor" });
  check("Accountant's expense waits for approval", pending.status === 201 && pending.json.data?.approvalStatus === "PENDING", pending.json);
  const expId = pending.json.data?.id;
  const adminNote = await prisma.notification.findFirst({ where: { userId: rrnUser.id, dedupeKey: `expense-pending:${expId}:${rrnUser.id}` } });
  check("Branch admin is notified of the pending expense", !!adminNote && adminNote.link === "/admin/expenses?status=PENDING", adminNote);

  const mid = await rrn("GET", `/api/reports?from=${month}&to=${today}&branchId=${branches.RRN}`);
  check("Pending expense is not counted in the report", mid.json.data?.totals.expenses === base.expenses, { base: base.expenses, now: mid.json.data?.totals.expenses });

  const accApprove = await acc("PATCH", `/api/expenses/${expId}`, { decision: "APPROVED" });
  check("Accountant cannot approve", accApprove.status === 403, accApprove.status);
  const otherBranch = await hsr("PATCH", `/api/expenses/${expId}`, { decision: "APPROVED" });
  check("Another branch's admin cannot approve", otherBranch.status === 403 || otherBranch.status === 404, otherBranch.status);
  const approve = await rrn("PATCH", `/api/expenses/${expId}`, { decision: "APPROVED" });
  check("Branch admin approves", approve.status === 200, approve.json);
  const twice = await rrn("PATCH", `/api/expenses/${expId}`, { decision: "APPROVED" });
  check("Approving twice is refused", twice.status === 409, twice.status);
  const accNote = await prisma.notification.findFirst({ where: { userId: accUser.id, notificationType: "EXPENSE_DECISION" }, orderBy: { createdAt: "desc" } });
  check("Accountant is told it was approved", accNote?.title === "Expense approved", accNote?.title);

  const after = await rrn("GET", `/api/reports?from=${month}&to=${today}&branchId=${branches.RRN}`);
  const t = after.json.data?.totals;
  check("Approved expense appears in the report (paise exact)", t?.expenses === base.expenses + 125050, { base: base.expenses, now: t?.expenses });
  check("Net = revenue − expenses", t && t.net === t.revenue - t.expenses, t);
  check("Revenue = received − refunds", t && t.revenue === t.received - t.refunded, t);

  const own = await rrn("POST", "/api/expenses", { branchId: branches.RRN, categoryId: category.id, description: "E2E admin petty cash", amount: "99", expenseDate: today });
  check("Admin's own expense is approved at once", own.status === 201 && own.json.data?.approvalStatus === "APPROVED", own.json);
  const noReason = await rrn("PATCH", `/api/expenses/${own.json.data?.id}`, { decision: "REJECTED" });
  check("Voiding needs a reason", noReason.status === 422 || noReason.status === 400, noReason.json);
  const voided = await rrn("PATCH", `/api/expenses/${own.json.data?.id}`, { decision: "REJECTED", reason: "E2E entered by mistake" });
  check("Admin voids an approved expense with a reason", voided.status === 200, voided.json);
  const audit = await prisma.auditLog.findFirst({ where: { entityType: "expense", entityId: own.json.data?.id, action: "VOID" } });
  check("Void is written to the audit log", !!audit && audit.reason === "E2E entered by mistake", audit);
  const reject = await acc("POST", "/api/expenses", { branchId: branches.RRN, categoryId: category.id, description: "E2E to reject", amount: "10", expenseDate: today });
  await rrn("PATCH", `/api/expenses/${reject.json.data?.id}`, { decision: "REJECTED", reason: "E2E not needed" });
  const reApprove = await rrn("PATCH", `/api/expenses/${reject.json.data?.id}`, { decision: "APPROVED" });
  check("A rejected expense cannot be approved later", reApprove.status === 409, reApprove.status);

  // ── Report scoping ──
  const hsrScope = await hsr("GET", `/api/reports?from=${month}&to=${today}&branchId=${branches.RRN}`);
  check("Hosur admin cannot see the RR Nagar report", hsrScope.status === 403 || hsrScope.status === 404 || (hsrScope.json.data?.branches ?? []).every((b: { id: string }) => b.id !== branches.RRN), hsrScope.json);
  const insReport = await ins("GET", `/api/reports?from=${month}&to=${today}`);
  check("Instructor cannot see finance reports", insReport.status === 403, insReport.status);
  const missing = await rrn("GET", "/api/reports");
  check("Report without dates is a 400", missing.status === 400, missing.status);
  const all = await sup("GET", `/api/reports?from=${month}&to=${today}`);
  const sumNet = (all.json.data?.branches ?? []).reduce((s: number, b: { net: number }) => s + b.net, 0);
  check("Super admin totals equal the sum of branches", all.status === 200 && sumNet === all.json.data?.totals.net, { sumNet, total: all.json.data?.totals.net });

  // ── Excel export ──
  const xlsx = await acc("GET", `/api/exports/finance?from=${month}&to=${today}&branchId=${branches.RRN}`);
  check("Finance Excel downloads", xlsx.status === 200 && xlsx.type.includes("spreadsheetml") && xlsx.bytes > 4000 && xlsx.disposition.includes(".xlsx"), { status: xlsx.status, type: xlsx.type, bytes: xlsx.bytes });
  const xlsxIns = await ins("GET", `/api/exports/finance?from=${month}&to=${today}`);
  check("Instructor cannot export finance", xlsxIns.status === 403, xlsxIns.status);
  const xlsxBad = await acc("GET", `/api/exports/finance?from=${today}&to=${month}x`);
  check("Bad export range is a 400", xlsxBad.status === 400, xlsxBad.status);
  const xlsxOther = await hsr("GET", `/api/exports/finance?from=${month}&to=${today}&branchId=${branches.RRN}`);
  check("Hosur admin cannot export RR Nagar", xlsxOther.status === 403 || xlsxOther.status === 404, xlsxOther.status);

  // ── Payment notification ──
  const grade = await prisma.gradeGroup.findFirstOrThrow({ where: { minimumGrade: 4 } });
  const pkg = await prisma.coursePackage.findFirstOrThrow({ where: { packageName: "Robotics 6 Months" } });
  const stamp = Date.now().toString().slice(-6);
  const st = await rrn("POST", "/api/students", { branchId: branches.RRN, fullName: "E2E Notify Kid", gradeGroupId: grade.id, parentMode: "NEW", parentName: "E2E Notify Mum", parentPhone: `6${stamp}555`.slice(0, 10), relationship: "Mother" });
  const link = await prisma.parentStudent.findFirstOrThrow({ where: { studentId: st.json.data.id } });
  const login = await rrn("POST", `/api/students/${st.json.data.id}/parents/${link.parentId}/login`, { email: `e2e.notify.${stamp}@example.com` });
  const en = await rrn("POST", "/api/enrolments", { studentId: st.json.data.id, packageId: pkg.id, gradeGroupId: grade.id, startDate: today });
  const pay = await acc("POST", `/api/enrolments/${en.json.data?.id}/payments`, { amount: "500", paymentMethod: "CASH", paymentDate: today });
  const parentUserId = (await prisma.parent.findUniqueOrThrow({ where: { id: link.parentId } })).userId!;
  const note = await prisma.notification.findFirst({ where: { userId: parentUserId, dedupeKey: `payment:${pay.json.data?.id}:${parentUserId}` } });
  check("Parent is notified when a payment is recorded", login.status === 201 && pay.status === 201 && note?.notificationType === "PAYMENT_RECEIVED" && note.link === "/parent/fees", { login: login.status, pay: pay.status, note });
  await prisma.user.update({ where: { id: parentUserId }, data: { isActive: false } });

  // ── Notifications API ──
  const inbox = await rrn("GET", "/api/notifications?unread=1");
  check("Admin inbox lists unread notifications", inbox.status === 200 && Array.isArray(inbox.json.data) && inbox.json.data.length > 0, inbox.json);
  const readAll = await rrn("POST", "/api/notifications");
  const unreadLeft = await prisma.notification.count({ where: { userId: rrnUser.id, isRead: false } });
  check("Mark all read clears the admin's unread count", readAll.status === 200 && unreadLeft === 0, { status: readAll.status, unreadLeft });
  const page = await rrn("GET", "/admin/notifications");
  check("Notifications page renders", page.status === 200, page.status);

  // ── Daily reminders (cron) ──
  const noAuth = await fetch(`${BASE}/api/cron/reminders`);
  check("Cron refuses requests without the secret", noAuth.status === 401, noAuth.status);
  const wrong = await fetch(`${BASE}/api/cron/reminders`, { headers: { authorization: "Bearer nope" } });
  check("Cron refuses a wrong secret", wrong.status === 401, wrong.status);
  const hdr = { authorization: `Bearer ${process.env.CRON_SECRET}` };
  const run1 = await fetch(`${BASE}/api/cron/reminders`, { headers: hdr });
  const r1 = await run1.json();
  const countAfter1 = await prisma.notification.count();
  const run2 = await fetch(`${BASE}/api/cron/reminders`, { headers: hdr });
  const r2 = await run2.json();
  const countAfter2 = await prisma.notification.count();
  check("Cron runs with the secret", run1.status === 200 && r1.date === today, r1);
  check("Running reminders twice creates no duplicates", run2.status === 200 && countAfter2 === countAfter1, { r1: r1.created, r2: r2.created, countAfter1, countAfter2 });

  // ── Pages ──
  for (const [who, path] of [[rrn, "/admin/dashboard"], [acc, "/admin/dashboard"], [rrn, "/admin/expenses"], [acc, "/admin/reports"], [ins, "/instructor/notifications"]] as const) {
    const res = await who("GET", path);
    check(`${path} renders`, res.status === 200 && !res.text.includes("Application error"), res.status);
  }
  const dash = await acc("GET", "/admin/dashboard");
  check("Dashboard shows finance KPIs and the trend chart", dash.text.includes("Collected this month") && dash.text.includes("View as table"), dash.status);
  const rep = await acc("GET", `/admin/reports?from=${month}&to=${today}`);
  check("Reports page renders both charts", (rep.text.match(/View as table/g) ?? []).length >= 2, rep.status);
  const insDash = await ins("GET", "/admin/expenses");
  check("Instructor is kept out of admin expenses", insDash.status !== 200 || !insDash.text.includes("E2E kit purchase"), insDash.status);

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll Phase 6 checks passed");
}

main()
  .catch((e) => { console.error(e); failures++; })
  .finally(async () => { await prisma.$disconnect(); process.exit(failures ? 1 : 0); });
