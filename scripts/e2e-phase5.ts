/**
 * End-to-end check of Phase 5 (parent logins and parent-portal isolation).
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates records tagged "E2E".
 *   npx tsx --env-file=.env scripts/e2e-phase5.ts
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
    const text = type.includes("json") || type.includes("html") ? await res.text() : "";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test responses are loosely typed
    let json: { data?: any; error?: string } = {};
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text, type, location: res.headers.get("location") };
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
  const otherParent = await as("parent@stemhub.local");
  const branches = Object.fromEntries((await prisma.branch.findMany()).map((b) => [b.branchCode, b.id]));
  const grade = await prisma.gradeGroup.findFirstOrThrow({ where: { minimumGrade: 4 } });
  const pkg = await prisma.coursePackage.findFirstOrThrow({ where: { packageName: "Robotics 6 Months" } });
  const stamp = Date.now().toString().slice(-6);
  const today = istToday();

  const st = await rrn("POST", "/api/students", { branchId: branches.RRN, fullName: "E2E Family Kid", gradeGroupId: grade.id, parentMode: "NEW", parentName: "E2E Family Mum", parentPhone: `7${stamp}333`.slice(0, 10), relationship: "Mother" });
  const studentId = st.json.data.id;
  const sibling = await rrn("POST", "/api/students", { branchId: branches.RRN, fullName: "E2E Other Kid", gradeGroupId: grade.id, parentMode: "NEW", parentName: "E2E Other Dad", parentPhone: `7${stamp}444`.slice(0, 10), relationship: "Father" });
  const otherStudentId = sibling.json.data.id;
  const link = await prisma.parentStudent.findFirstOrThrow({ where: { studentId } });
  const en = await rrn("POST", "/api/enrolments", { studentId, packageId: pkg.id, gradeGroupId: grade.id, startDate: today });
  const pay = await acc("POST", `/api/enrolments/${en.json.data.id}/payments`, { amount: "5000", paymentMethod: "CASH", paymentDate: today });
  const receiptId = pay.json.data?.receipt?.id;
  check("Setup: student, enrolment and payment", st.status === 201 && en.status === 201 && pay.status === 201, { st: st.status, en: en.status, pay: pay.status });

  const hsrLogin = await hsr("POST", `/api/students/${studentId}/parents/${link.parentId}/login`, { email: `e2e.mum.${stamp}@example.com` });
  check("Another branch cannot create the parent login", hsrLogin.status === 403, hsrLogin.status);
  const wrongPair = await rrn("POST", `/api/students/${otherStudentId}/parents/${link.parentId}/login`, { email: `e2e.mum.${stamp}@example.com` });
  check("Login only for a parent linked to that student", wrongPair.status === 404, wrongPair.status);
  const login = await rrn("POST", `/api/students/${studentId}/parents/${link.parentId}/login`, { email: `e2e.mum.${stamp}@example.com` });
  check("Branch admin creates the parent login", login.status === 201 && login.json.data?.temporaryPassword?.length >= 12, login.json);
  const parentRow = await prisma.parent.findUniqueOrThrow({ where: { id: link.parentId }, include: { user: { include: { branchRoles: true } } } });
  check("Parent record is linked to a PARENT login", parentRow.user?.branchRoles.some((r) => r.role === "PARENT") === true && parentRow.user?.mustChangePassword === true);
  const again = await rrn("POST", `/api/students/${studentId}/parents/${link.parentId}/login`, {});
  check("Second request resets the password instead of duplicating", again.status === 201 && again.json.data?.reset === true, again.json);

  const mum = await asId(parentRow.userId!);
  const first = await mum("GET", "/parent/dashboard");
  check("Temporary password sends the parent to the account page first", first.text.includes("/account?required=1") && !first.text.includes("E2E Family Kid"), first.status);
  // The parent chooses their own password (covered in detail by e2e-phase7).
  await prisma.user.update({ where: { id: parentRow.userId! }, data: { mustChangePassword: false } });
  const home = await mum("GET", "/parent/dashboard");
  check("Parent dashboard shows their child", home.status === 200 && home.text.includes("E2E Family Kid") && !home.text.includes("E2E Other Kid"), home.status);
  const child = await mum("GET", `/parent/children/${studentId}`);
  check("Parent opens their child's page", child.status === 200 && child.text.includes("Class history"), child.status);
  const notMine = await mum("GET", `/parent/children/${otherStudentId}`);
  check("Parent cannot open another child's page", notMine.status === 404 || !notMine.text.includes("E2E Other Kid"), notMine.status);
  const otherHome = await otherParent("GET", `/parent/children/${studentId}`);
  check("Other parent cannot open this child", otherHome.status === 404 || !otherHome.text.includes("E2E Family Kid"), otherHome.status);

  const pdf = await mum("GET", `/api/receipts/${receiptId}/pdf`);
  check("Parent downloads their child's receipt", pdf.status === 200 && pdf.type.includes("pdf"), pdf.status);
  const pdfOther = await otherParent("GET", `/api/receipts/${receiptId}/pdf`);
  check("Other parent cannot download it", pdfOther.status === 403, pdfOther.status);
  const fees = await mum("GET", "/parent/fees");
  check("Fees page shows the payment", fees.status === 200 && fees.text.includes("Download receipt"), fees.status);

  await prisma.parentStudent.update({ where: { parentId_studentId: { parentId: link.parentId, studentId } }, data: { canViewFinance: false } });
  const hiddenPdf = await mum("GET", `/api/receipts/${receiptId}/pdf`);
  check("Receipt hidden once fee access is turned off", hiddenPdf.status === 403, hiddenPdf.status);
  const hiddenFees = await mum("GET", "/parent/fees");
  check("Fees page hides the amounts", hiddenFees.status === 200 && !hiddenFees.text.includes("Download receipt") && hiddenFees.text.includes("shared with another guardian"), hiddenFees.status);

  const adminPage = await mum("GET", "/admin/dashboard");
  check("Parent cannot open the admin portal", adminPage.status === 307 || adminPage.status === 302 || adminPage.status === 303 || (adminPage.status === 200 && !adminPage.text.includes("Welcome, ")), [adminPage.status, adminPage.location]);
  const api = await mum("GET", `/api/students/${studentId}`);
  check("Parent cannot use staff APIs", api.status === 403, api.status);

  await prisma.user.update({ where: { id: parentRow.userId! }, data: { isActive: false } });
  console.log(`\n${failures === 0 ? "All checks passed" : `${failures} check(s) failed`}`);
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());
