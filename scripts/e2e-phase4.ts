/**
 * End-to-end check of Phase 4 (staff logins, batches, sessions, attendance, reports, instructor access).
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates records tagged "E2E".
 *   npx tsx --env-file=.env scripts/e2e-phase4.ts
 */
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE, passwordVersion, signSession } from "../lib/auth/token";

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
let failures = 0;

async function asId(userId: string) {
  const cookie = `${SESSION_COOKIE}=${await signSession({ userId, pwv: await passwordVersion((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).passwordHash) })}`;
  return async (method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE + path, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
}
const as = async (email: string) => asId((await prisma.user.findUniqueOrThrow({ where: { email } })).id);

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(JSON.stringify(detail)).slice(0, 500)}`}`);
}
const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function main() {
  const rrn = await as("rrnagar.admin@stemhub.local");
  const hsr = await as("hosur.admin@stemhub.local");
  const acc = await as("accounts@stemhub.local");
  const ins = await as("instructor.rrn@stemhub.local");
  const branches = Object.fromEntries((await prisma.branch.findMany()).map((b) => [b.branchCode, b.id]));
  const grade = await prisma.gradeGroup.findFirstOrThrow({ where: { minimumGrade: 4 } });
  const pkg = await prisma.coursePackage.findFirstOrThrow({ where: { packageName: "Robotics 6 Months" } });
  const insRow = await prisma.instructor.findFirstOrThrow({ where: { user: { email: "instructor.rrn@stemhub.local" } } });
  const today = istToday();
  const stamp = Date.now().toString().slice(-6);

  // ── Staff logins ──
  const newIns = await rrn("POST", "/api/staff", { fullName: "E2E Instructor", email: `e2e.ins.${stamp}@stemhub.local`, role: "INSTRUCTOR", branchId: branches.RRN });
  check("Branch admin creates an instructor login", newIns.status === 201 && (newIns.json.data?.temporaryPassword?.length ?? 0) >= 12, newIns);
  const newInsRow = await prisma.instructor.findUnique({ where: { userId: newIns.json.data?.id } });
  const newUser = await prisma.user.findUnique({ where: { id: newIns.json.data?.id } });
  check("Instructor profile and forced password change set up", /^RRN-INS-\d{3}$/.test(newInsRow?.employeeCode ?? "") && newUser?.mustChangePassword === true, newInsRow);
  check("Temporary password is stored only as a hash", Boolean(newUser?.passwordHash?.startsWith("$2")) && !newUser?.passwordHash?.includes(newIns.json.data?.temporaryPassword));
  const dupEmail = await rrn("POST", "/api/staff", { fullName: "X", email: `e2e.ins.${stamp}@stemhub.local`, role: "ACCOUNTANT", branchId: branches.RRN });
  check("Duplicate email refused", dupEmail.status === 409, dupEmail);
  const promote = await rrn("POST", "/api/staff", { fullName: "X", email: `e2e.admin.${stamp}@stemhub.local`, role: "BRANCH_ADMIN", branchId: branches.RRN });
  check("Branch admin cannot create another branch admin", promote.status === 403, promote);
  const crossBranch = await hsr("POST", "/api/staff", { fullName: "X", email: `e2e.x.${stamp}@stemhub.local`, role: "INSTRUCTOR", branchId: branches.RRN });
  check("Hosur admin cannot add staff at RR Nagar", crossBranch.status === 403, crossBranch);

  // ── Students with enrolments ──
  const mk = async (name: string, phone: string) => {
    const st = await rrn("POST", "/api/students", { branchId: branches.RRN, fullName: name, gradeGroupId: grade.id, parentMode: "NEW", parentName: `${name} Parent`, parentPhone: phone, relationship: "Father" });
    const en = await rrn("POST", "/api/enrolments", { studentId: st.json.data.id, packageId: pkg.id, gradeGroupId: grade.id, startDate: plusDays(today, -7) });
    return en.json.data;
  };
  const e1 = await mk("E2E Learner One", `8${stamp}111`.slice(0, 10));
  const e2 = await mk("E2E Learner Two", `8${stamp}222`.slice(0, 10));
  check("Two enrolments ready", Boolean(e1?.id && e2?.id), { e1, e2 });

  // ── Batches ──
  const course = await prisma.course.findFirstOrThrow({ where: { courseName: "Robotics" } });
  const batchBody = {
    branchId: branches.RRN, courseId: course.id, batchName: `E2E Batch ${stamp}`, instructorId: insRow.id, gradeGroupId: grade.id,
    startDate: plusDays(today, -7), capacity: "1", classDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"], startTime: "16:00", endTime: "17:30",
  };
  const hsrBatch = await hsr("POST", "/api/batches", batchBody);
  check("Hosur admin cannot create an RR Nagar batch", hsrBatch.status === 403, hsrBatch);
  const badTimes = await rrn("POST", "/api/batches", { ...batchBody, endTime: "15:00" });
  check("End time before start time is rejected", badTimes.status === 422, badTimes);
  const batch = await rrn("POST", "/api/batches", batchBody);
  check("Batch created", batch.status === 201, batch);
  const bid = batch.json.data.id;

  const futureJoin = await rrn("POST", `/api/batches/${bid}/students`, { enrolmentId: e1.id, joinedAt: plusDays(today, 1) });
  check("Joining date in the future is refused", futureJoin.status === 422, futureJoin);
  const join1 = await rrn("POST", `/api/batches/${bid}/students`, { enrolmentId: e1.id, joinedAt: plusDays(today, -7) });
  check("Student added to batch", join1.status === 201, join1);
  const join2 = await rrn("POST", `/api/batches/${bid}/students`, { enrolmentId: e2.id });
  check("Capacity is enforced", join2.status === 409, join2);
  const insJoin = await ins("POST", `/api/batches/${bid}/students`, { enrolmentId: e2.id });
  check("Instructor cannot change batch membership", insJoin.status === 403, insJoin);

  // ── Sessions ──
  const gen = await rrn("POST", `/api/batches/${bid}/sessions`, { from: plusDays(today, -7), count: 10 });
  check("Ten classes generated on class days", gen.status === 201 && gen.json.data?.created === 10, gen);
  const regen = await rrn("POST", `/api/batches/${bid}/sessions`, { from: plusDays(today, -7), count: 2 });
  const sessions = await prisma.classSession.findMany({ where: { batchId: bid }, orderBy: { sessionNumber: "asc" } });
  const dates = sessions.map((s) => s.sessionDate.toISOString().slice(0, 10));
  check("Re-generating skips dates that already have a class", regen.status === 201 && new Set(dates).size === dates.length && sessions.length === 12, dates);
  check("Session numbers follow date order", sessions.every((s, i) => s.sessionNumber === i + 1 && (i === 0 || dates[i - 1] < dates[i])), dates);

  const past = sessions.find((s) => s.sessionDate.toISOString().slice(0, 10) === plusDays(today, -1))!;
  const future = sessions.find((s) => s.sessionDate.toISOString().slice(0, 10) === plusDays(today, 1))!;
  const view = await ins("GET", `/api/sessions/${past.id}`);
  check("Instructor opens their class with the roster", view.status === 200 && view.json.data?.canMark === true && view.json.data?.roster?.length === 1, view.json.data?.roster?.length);
  const hsrView = await hsr("GET", `/api/sessions/${past.id}`);
  check("Other branch admin cannot open the class", hsrView.status === 404, hsrView.status);
  const otherIns = await asId(newIns.json.data.id);
  const otherView = await otherIns("GET", `/api/sessions/${past.id}`);
  check("Unassigned instructor cannot open the class", otherView.status === 404, otherView.status);

  // ── Attendance ──
  const key = `att_${e1.id}`;
  const accMark = await acc("POST", `/api/sessions/${past.id}/attendance`, { [key]: "PRESENT" });
  check("Accountant cannot mark attendance", accMark.status === 403, accMark);
  const futureMark = await ins("POST", `/api/sessions/${future.id}/attendance`, { [key]: "PRESENT" });
  check("Future class cannot be marked yet", futureMark.status === 409, futureMark);
  const empty = await ins("POST", `/api/sessions/${past.id}/attendance`, {});
  check("Every student must be marked", empty.status === 422, empty);
  const mark = await ins("POST", `/api/sessions/${past.id}/attendance`, { [key]: "PRESENT", topic: "E2E sensors" });
  check("Instructor marks attendance", mark.status === 200, mark);
  const prog = await prisma.$queryRaw<{ completed_sessions: number }[]>`SELECT completed_sessions::int FROM enrolment_progress WHERE enrolment_id = ${e1.id}::uuid`;
  check("Progress counts the completed, present class", prog[0]?.completed_sessions === 1, prog);

  const noReason = await ins("POST", `/api/sessions/${past.id}/attendance`, { [key]: "ABSENT" });
  check("Correction without a reason is refused", noReason.status === 422, noReason);
  const corr = await ins("POST", `/api/sessions/${past.id}/attendance`, { [key]: "ABSENT", correctionReason: "E2E marked by mistake" });
  check("Correction with a reason is saved", corr.status === 200 && corr.json.data?.corrected === 1, corr);
  const audit = await prisma.auditLog.findFirst({ where: { entityType: "session_attendance", action: "CORRECT", reason: "E2E marked by mistake" } });
  check("Correction is in the audit log", Boolean(audit));
  const prog2 = await prisma.$queryRaw<{ completed_sessions: number }[]>`SELECT completed_sessions::int FROM enrolment_progress WHERE enrolment_id = ${e1.id}::uuid`;
  check("Progress drops after the correction", prog2[0]?.completed_sessions === 0, prog2);
  await ins("POST", `/api/sessions/${past.id}/attendance`, { [key]: "PRESENT", correctionReason: "E2E arrived late" });

  const report = await ins("POST", `/api/sessions/${past.id}/report`, { description: "E2E built a line follower", skillsLearned: "Sensors", [`remark_${e1.id}`]: "Great focus" });
  check("Class report saved", report.status === 200, report);
  const rep = await prisma.sessionReport.findFirst({ where: { attendance: { classSessionId: past.id } } });
  check("Report stored per present student with remarks", rep?.instructorRemarks === "Great focus", rep);

  // ── Cancel / reschedule ──
  const cancelMarked = await rrn("PATCH", `/api/sessions/${past.id}`, { action: "CANCEL", reason: "E2E" });
  check("A class with attendance cannot be cancelled", cancelMarked.status === 409, cancelMarked);
  const insCancel = await ins("PATCH", `/api/sessions/${future.id}`, { action: "CANCEL", reason: "E2E" });
  check("Instructor cannot cancel classes", insCancel.status === 403, insCancel);
  const cancel = await rrn("PATCH", `/api/sessions/${future.id}`, { action: "CANCEL", reason: "E2E holiday" });
  check("Admin cancels a future class with a reason", cancel.status === 200, cancel);

  // ── Transfer keeps history ──
  const b2 = await rrn("POST", "/api/batches", { ...batchBody, batchName: `E2E Batch B ${stamp}`, capacity: "" });
  const move = await rrn("POST", `/api/batches/${b2.json.data.id}/students`, { enrolmentId: e1.id, reason: "E2E timing change" });
  const links = await prisma.batchStudent.findMany({ where: { enrolmentId: e1.id }, orderBy: { joinedAt: "asc" } });
  check("Transfer closes the old membership and opens a new one", move.status === 201 && links.length === 2 && links.filter((l) => l.leftAt === null).length === 1, links);
  const stillThere = await ins("GET", `/api/sessions/${past.id}`);
  check("Past attendance still shows the transferred student", stillThere.json.data?.roster?.some((r: { enrolmentId: string }) => r.enrolmentId === e1.id), stillThere.json.data?.roster);

  // ── Database guard ──
  try {
    await prisma.sessionAttendance.create({ data: { classSessionId: past.id, studentId: e2.studentId, enrolmentId: e2.id, attendance: "PRESENT" } });
    check("Attendance for a non-member is blocked by the database", false);
  } catch (e) {
    check("Attendance for a non-member is blocked by the database", /not a member/i.test(String(e)), String(e).slice(0, 200));
  }

  // Leave the extra login unusable.
  await prisma.user.update({ where: { id: newIns.json.data.id }, data: { isActive: false } });

  console.log(`\n${failures === 0 ? "All checks passed" : `${failures} check(s) failed`}`);
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());
