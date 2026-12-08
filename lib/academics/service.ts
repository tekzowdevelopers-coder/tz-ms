import "server-only";
import type { AttendanceStatus, ClassSessionStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { parseDateOnly, todayIst } from "@/lib/dates";
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, assertId, parseOrThrow } from "@/lib/errors";
import { assertBranchAccess, branchScope, type CurrentUser } from "@/lib/permissions";
import { optText, reqText } from "@/lib/validation/common";
import { addDays } from "@/lib/billing/schedule";
import { ATTENDANCE_STATUSES, WEEKDAYS, type Weekday } from "./constants";
import { notify, parentUsersOf } from "@/lib/notifications/service";

type Tx = Prisma.TransactionClient;
const ACADEMIC_ADMINS = ["BRANCH_ADMIN" as const];

// ───────────────────────── Time helpers (TIME columns hold IST wall-clock) ─────────────────────────

export const toTime = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);
export const fmtTime = (d: Date | null | undefined) => (d ? d.toISOString().slice(11, 16) : "");
export function fmtTime12(d: Date | null | undefined) {
  if (!d) return "";
  const [h, m] = fmtTime(d).split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const weekdayOf = (d: Date): Weekday => WEEKDAYS[(d.getUTCDay() + 6) % 7].id;

// ───────────────────────── Access ─────────────────────────

/** The instructor row for this user, if they teach. */
export async function instructorOf(user: CurrentUser) {
  if (!user.roles.some((r) => r.role === "INSTRUCTOR")) return null;
  return prisma.instructor.findUnique({ where: { userId: user.id } });
}

/** Admins of the branch, or the instructor assigned to the batch (or the session). */
async function assertCanTeach(user: CurrentUser, batch: { branchId: string; instructorId: string | null }, sessionInstructorId?: string | null) {
  if (user.isSuperAdmin || user.roles.some((r) => r.branchId === batch.branchId && r.role === "BRANCH_ADMIN")) return "admin" as const;
  const ins = await instructorOf(user);
  if (ins && ins.isActive && user.roles.some((r) => r.branchId === batch.branchId && r.role === "INSTRUCTOR") && (ins.id === batch.instructorId || ins.id === sessionInstructorId))
    return "instructor" as const;
  throw new AuthorizationError("Only the batch's instructor or a branch admin can do this");
}

/** Batches visible to the user: all in admin/accountant branches, plus their own as instructor. */
async function batchScopeWhere(user: CurrentUser): Promise<Prisma.BatchWhereInput> {
  const scope = branchScope(user, ["BRANCH_ADMIN", "ACCOUNTANT"]);
  if (scope === "ALL") return { branch: { organizationId: user.organizationId } };
  const ins = await instructorOf(user);
  const or: Prisma.BatchWhereInput[] = [{ branchId: { in: scope } }];
  if (ins) or.push({ instructorId: ins.id }, { classSessions: { some: { instructorId: ins.id } } });
  return { OR: or };
}

// ───────────────────────── Batches ─────────────────────────

const batchSchema = z
  .object({
    branchId: z.uuid("Choose a branch"),
    courseId: z.uuid("Choose a course"),
    batchName: reqText(100, "Batch name"),
    instructorId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
    gradeGroupId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date"),
    endDate: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
    capacity: z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().min(1, "At least 1").max(200).optional()),
    classDays: z.array(z.enum(WEEKDAYS.map((w) => w.id) as [Weekday, ...Weekday[]])).default([]),
    startTime: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
    endTime: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
    isActive: z.boolean().default(true),
  })
  .superRefine((v, ctx) => {
    if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "End date is before the start date" });
    if (v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "End time must be after the start time" });
  });

export function batchInput(fd: FormData) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$ACTION") && k !== "classDays") o[k] = v;
  o.classDays = fd.getAll("classDays").map(String);
  o.isActive = fd.get("isActive") === "on";
  return o;
}

async function validateBatchRefs(user: CurrentUser, d: z.output<typeof batchSchema>) {
  await assertBranchAccess(user, d.branchId, ACADEMIC_ADMINS);
  const course = await prisma.course.findFirst({ where: { id: d.courseId, organizationId: user.organizationId } });
  if (!course) throw new ValidationError({ courseId: ["Choose a course"] });
  if (d.instructorId) {
    const ins = await prisma.instructor.findFirst({ where: { id: d.instructorId, isActive: true, user: { isActive: true, branchRoles: { some: { branchId: d.branchId, role: "INSTRUCTOR" } } } } });
    if (!ins) throw new ValidationError({ instructorId: ["This instructor does not teach at this branch"] });
  }
}

function batchData(d: z.output<typeof batchSchema>) {
  return {
    branchId: d.branchId,
    courseId: d.courseId,
    batchName: d.batchName,
    instructorId: d.instructorId ?? null,
    gradeGroupId: d.gradeGroupId ?? null,
    startDate: parseDateOnly(d.startDate),
    endDate: d.endDate ? parseDateOnly(d.endDate) : null,
    capacity: d.capacity ?? null,
    classDays: d.classDays,
    startTime: d.startTime ? toTime(d.startTime) : null,
    endTime: d.endTime ? toTime(d.endTime) : null,
    isActive: d.isActive,
  };
}

export async function createBatch(user: CurrentUser, input: unknown) {
  const d = parseOrThrow(batchSchema, input);
  await validateBatchRefs(user, d);
  return transaction(async (tx) => {
    const batch = await tx.batch.create({ data: batchData(d) });
    await writeAudit(tx, { userId: user.id, branchId: d.branchId, entityType: "batch", entityId: batch.id, action: "CREATE", newValues: { ...d } });
    return batch;
  });
}

export async function updateBatch(user: CurrentUser, id: string, input: unknown) {
  assertId(id);
  const existing = await prisma.batch.findFirst({ where: { id, branch: { organizationId: user.organizationId } } });
  if (!existing) throw new NotFoundError("Batch not found");
  const d = parseOrThrow(batchSchema, input);
  if (d.branchId !== existing.branchId) throw new ConflictError("A batch cannot move to another branch");
  if (d.courseId !== existing.courseId && (await prisma.batchStudent.count({ where: { batchId: id } })) > 0)
    throw new ConflictError("The course cannot change once students have joined");
  await validateBatchRefs(user, d);
  await transaction(async (tx) => {
    await tx.batch.update({ where: { id }, data: batchData(d) });
    if (existing.instructorId !== (d.instructorId ?? null)) {
      // Future, not-yet-held sessions follow the new instructor.
      await tx.classSession.updateMany({
        where: { batchId: id, status: "SCHEDULED", sessionDate: { gte: parseDateOnly(todayIst()) }, instructorId: existing.instructorId },
        data: { instructorId: d.instructorId ?? null },
      });
    }
    await writeAudit(tx, { userId: user.id, branchId: existing.branchId, entityType: "batch", entityId: id, action: "UPDATE", newValues: { ...d } });
  });
}

export async function listBatches(user: CurrentUser, f: { branchId?: string; courseId?: string; mine?: boolean; includeInactive?: boolean } = {}) {
  const and: Prisma.BatchWhereInput[] = [await batchScopeWhere(user)];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.courseId) and.push({ courseId: f.courseId });
  if (!f.includeInactive) and.push({ isActive: true });
  if (f.mine) {
    const ins = await instructorOf(user);
    and.push(ins ? { instructorId: ins.id } : { id: "00000000-0000-0000-0000-000000000000" });
  }
  const today = parseDateOnly(todayIst());
  const batches = await prisma.batch.findMany({
    where: { AND: and },
    orderBy: [{ isActive: "desc" }, { batchName: "asc" }],
    include: {
      branch: { select: { branchName: true, branchCode: true } },
      course: { select: { courseName: true } },
      gradeGroup: { select: { name: true } },
      instructor: { include: { user: { select: { fullName: true } } } },
      _count: { select: { students: { where: { leftAt: null } } } },
      classSessions: { where: { sessionDate: { gte: today }, status: "SCHEDULED" }, orderBy: { sessionDate: "asc" }, take: 1, select: { sessionDate: true, startTime: true } },
    },
  });
  return batches;
}

export async function getBatch(user: CurrentUser, id: string) {
  assertId(id);
  const batch = await prisma.batch.findFirst({
    where: { AND: [{ id }, await batchScopeWhere(user)] },
    include: {
      branch: { select: { id: true, branchName: true, branchCode: true } },
      course: { select: { id: true, courseName: true } },
      gradeGroup: { select: { id: true, name: true } },
      instructor: { include: { user: { select: { fullName: true, phone: true } } } },
      students: {
        orderBy: [{ leftAt: { sort: "asc", nulls: "first" } }, { joinedAt: "asc" }],
        include: {
          student: { select: { id: true, fullName: true, studentCode: true, parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true } } } } } },
          enrolment: { select: { id: true, enrolmentNumber: true, status: true, package: { select: { packageName: true, totalSessions: true } } } },
        },
      },
      classSessions: {
        orderBy: [{ sessionDate: "asc" }, { sessionNumber: "asc" }],
        include: { instructor: { include: { user: { select: { fullName: true } } } }, _count: { select: { attendance: { where: { attendance: "PRESENT" } } } } },
      },
    },
  });
  if (!batch) throw new NotFoundError("Batch not found");
  const enrolmentIds = batch.students.map((s) => s.enrolmentId);
  const progress = enrolmentIds.length
    ? await prisma.$queryRaw<{ enrolment_id: string; completed_sessions: number; progress_percentage: Prisma.Decimal }[]>`
        SELECT enrolment_id, completed_sessions::int, progress_percentage FROM enrolment_progress WHERE enrolment_id = ANY(${enrolmentIds}::uuid[])`
    : [];
  return { ...batch, progress: new Map(progress.map((p) => [p.enrolment_id, { completed: p.completed_sessions, pct: Number(p.progress_percentage) }])) };
}

/** Active enrolments in the batch's course and branch that are not already in this batch. */
export async function eligibleEnrolments(batch: { id: string; branchId: string; courseId: string }) {
  return prisma.enrolment.findMany({
    where: {
      branchId: batch.branchId,
      status: "ACTIVE",
      package: { courseId: batch.courseId },
      NOT: { batchLinks: { some: { batchId: batch.id, leftAt: null } } },
    },
    orderBy: { student: { fullName: "asc" } },
    select: {
      id: true, enrolmentNumber: true,
      student: { select: { fullName: true, studentCode: true } },
      package: { select: { packageName: true } },
      batchLinks: { where: { leftAt: null }, select: { batch: { select: { batchName: true } } } },
    },
  });
}

const joinSchema = z.object({
  enrolmentId: z.uuid("Choose a student"),
  reason: optText(300),
  joinedAt: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
});

/**
 * Adds an enrolment to a batch. If the student is in another batch of the same course, they are
 * transferred: the old membership is closed (history kept) and a new one opened.
 */
export async function addToBatch(user: CurrentUser, batchId: string, input: unknown) {
  assertId(batchId);
  const d = parseOrThrow(joinSchema, input);
  const batch = await prisma.batch.findFirst({ where: { id: batchId, branch: { organizationId: user.organizationId } } });
  if (!batch) throw new NotFoundError("Batch not found");
  await assertBranchAccess(user, batch.branchId, ACADEMIC_ADMINS);
  if (!batch.isActive) throw new ConflictError("This batch is closed");
  const enrolment = await prisma.enrolment.findFirst({ where: { id: d.enrolmentId, branchId: batch.branchId }, include: { student: true } });
  if (!enrolment) throw new ValidationError({ enrolmentId: ["Choose a student enrolled at this branch"] });
  if (enrolment.status !== "ACTIVE") throw new ConflictError("Only active enrolments can join a batch");

  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM batches WHERE id = ${batchId}::uuid FOR UPDATE`;
    if (batch.capacity) {
      const count = await tx.batchStudent.count({ where: { batchId, leftAt: null } });
      if (count >= batch.capacity) throw new ConflictError(`The batch is full (${batch.capacity} students). Increase the capacity first.`);
    }
    const today = parseDateOnly(todayIst());
    // Joining can be back-dated (student started before being added here), but not before the batch began.
    const joined = d.joinedAt ? parseDateOnly(d.joinedAt) : today;
    if (joined > today) throw new ValidationError({ joinedAt: ["The joining date cannot be in the future"] });
    if (joined < batch.startDate) throw new ValidationError({ joinedAt: ["The joining date is before the batch started"] });
    const current = await tx.batchStudent.findMany({ where: { enrolmentId: d.enrolmentId, leftAt: null }, include: { batch: true } });
    if (current.some((c) => c.batchId === batchId)) throw new ConflictError("Already in this batch");
    for (const c of current) {
      await tx.batchStudent.update({ where: { id: c.id }, data: { leftAt: joined < c.joinedAt ? c.joinedAt : joined } });
    }
    const previous = await tx.batchStudent.findUnique({ where: { batchId_enrolmentId: { batchId, enrolmentId: d.enrolmentId } } });
    const link = previous
      ? await tx.batchStudent.update({ where: { id: previous.id }, data: { leftAt: null } })
      : await tx.batchStudent.create({ data: { batchId, studentId: enrolment.studentId, enrolmentId: d.enrolmentId, joinedAt: joined } });
    await writeAudit(tx, {
      userId: user.id, branchId: batch.branchId, entityType: "batch_student", entityId: link.id, action: current.length ? "TRANSFER" : "JOIN",
      oldValues: current.length ? { fromBatches: current.map((c) => c.batch.batchName) } : undefined,
      newValues: { batch: batch.batchName, student: enrolment.student.fullName }, reason: d.reason,
    });
    return link;
  });
}

export async function removeFromBatch(user: CurrentUser, batchStudentId: string, input: unknown) {
  assertId(batchStudentId);
  const d = parseOrThrow(z.object({ reason: reqText(300, "Reason") }), input);
  const link = await prisma.batchStudent.findFirst({ where: { id: batchStudentId, batch: { branch: { organizationId: user.organizationId } } }, include: { batch: true } });
  if (!link || link.leftAt) throw new NotFoundError();
  await assertBranchAccess(user, link.batch.branchId, ACADEMIC_ADMINS);
  const today = parseDateOnly(todayIst());
  await transaction(async (tx) => {
    await tx.batchStudent.update({ where: { id: link.id }, data: { leftAt: today < link.joinedAt ? link.joinedAt : today } });
    await writeAudit(tx, { userId: user.id, branchId: link.batch.branchId, entityType: "batch_student", entityId: link.id, action: "LEAVE", reason: d.reason });
  });
  return link.batchId;
}

// ───────────────────────── Sessions ─────────────────────────

const generateSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date"),
  count: z.coerce.number().int().min(1, "At least 1").max(120, "At most 120 at a time"),
});

/** Creates sessions on the batch's class days, skipping dates that already have one. */
export async function generateSessions(user: CurrentUser, batchId: string, input: unknown) {
  assertId(batchId);
  const d = parseOrThrow(generateSchema, input);
  const batch = await prisma.batch.findFirst({ where: { id: batchId, branch: { organizationId: user.organizationId } }, include: { course: true } });
  if (!batch) throw new NotFoundError("Batch not found");
  await assertBranchAccess(user, batch.branchId, ACADEMIC_ADMINS);
  const days = (Array.isArray(batch.classDays) ? batch.classDays : []) as Weekday[];
  if (!days.length) throw new ConflictError("Set the batch's class days first");
  const pkgMinutes = await prisma.coursePackage.findFirst({ where: { courseId: batch.courseId }, select: { sessionDurationMinutes: true } });
  const duration = batch.startTime && batch.endTime ? Math.round((batch.endTime.getTime() - batch.startTime.getTime()) / 60000) : (pkgMinutes?.sessionDurationMinutes ?? 90);

  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM batches WHERE id = ${batchId}::uuid FOR UPDATE`;
    const existing = await tx.classSession.findMany({ where: { batchId }, select: { sessionDate: true, sessionNumber: true } });
    const taken = new Set(existing.map((s) => isoDate(s.sessionDate)));
    let number = existing.reduce((m, s) => Math.max(m, s.sessionNumber), 0);
    let date = parseDateOnly(d.from < isoDate(batch.startDate) ? isoDate(batch.startDate) : d.from);
    const created: Date[] = [];
    for (let guard = 0; created.length < d.count && guard < 800; guard++, date = addDays(date, 1)) {
      if (batch.endDate && date > batch.endDate) break;
      if (!days.includes(weekdayOf(date)) || taken.has(isoDate(date))) continue;
      created.push(date);
    }
    if (!created.length) throw new ConflictError("No free class days in that range");
    await tx.classSession.createMany({
      data: created.map((dt) => ({
        branchId: batch.branchId, batchId, instructorId: batch.instructorId, sessionNumber: ++number, sessionDate: dt,
        startTime: batch.startTime, endTime: batch.endTime, durationMinutes: duration, createdBy: user.id,
      })),
    });
    await renumber(tx, batchId);
    await writeAudit(tx, { userId: user.id, branchId: batch.branchId, entityType: "batch", entityId: batchId, action: "GENERATE_SESSIONS", newValues: { count: created.length, from: isoDate(created[0]), to: isoDate(created[created.length - 1]) } });
    return created.length;
  });
}

/** Keeps session numbers in date order (temporary offset avoids the unique constraint while shuffling). */
async function renumber(tx: Tx, batchId: string) {
  const sessions = await tx.classSession.findMany({ where: { batchId }, orderBy: [{ sessionDate: "asc" }, { startTime: "asc" }, { createdAt: "asc" }], select: { id: true, sessionNumber: true } });
  if (sessions.every((s, i) => s.sessionNumber === i + 1)) return;
  await tx.$executeRaw`UPDATE class_sessions SET session_number = session_number + 100000 WHERE batch_id = ${batchId}::uuid`;
  for (const [i, s] of sessions.entries()) await tx.classSession.update({ where: { id: s.id }, data: { sessionNumber: i + 1 } });
}

const sessionSchema = z
  .object({
    sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
    startTime: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
    endTime: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
    topic: optText(200),
    instructorId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  })
  .superRefine((v, ctx) => {
    if (v.startTime && v.endTime && v.endTime <= v.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "End time must be after the start time" });
  });

export async function addSession(user: CurrentUser, batchId: string, input: unknown) {
  assertId(batchId);
  const d = parseOrThrow(sessionSchema, input);
  const batch = await prisma.batch.findFirst({ where: { id: batchId, branch: { organizationId: user.organizationId } } });
  if (!batch) throw new NotFoundError("Batch not found");
  await assertBranchAccess(user, batch.branchId, ACADEMIC_ADMINS);
  const start = d.startTime ? toTime(d.startTime) : batch.startTime;
  const end = d.endTime ? toTime(d.endTime) : batch.endTime;
  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM batches WHERE id = ${batchId}::uuid FOR UPDATE`;
    const max = await tx.classSession.aggregate({ where: { batchId }, _max: { sessionNumber: true } });
    const s = await tx.classSession.create({
      data: {
        branchId: batch.branchId, batchId, instructorId: d.instructorId ?? batch.instructorId, sessionNumber: (max._max.sessionNumber ?? 0) + 1,
        sessionDate: parseDateOnly(d.sessionDate), startTime: start, endTime: end,
        durationMinutes: start && end ? Math.round((end.getTime() - start.getTime()) / 60000) : 90, topic: d.topic, createdBy: user.id,
      },
    });
    await renumber(tx, batchId);
    await writeAudit(tx, { userId: user.id, branchId: batch.branchId, entityType: "class_session", entityId: s.id, action: "CREATE", newValues: { ...d } });
    return s;
  });
}

const sessionUpdateSchema = z.object({
  action: z.enum(["CANCEL", "RESCHEDULE", "TOPIC"]),
  sessionDate: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  startTime: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
  endTime: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
  topic: optText(200),
  reason: optText(300),
});

/** Cancel or reschedule a session (admins), or set its topic (admins or its instructor). */
export async function updateSession(user: CurrentUser, sessionId: string, input: unknown) {
  assertId(sessionId);
  const d = parseOrThrow(sessionUpdateSchema, input);
  const s = await prisma.classSession.findFirst({ where: { id: sessionId, branch: { organizationId: user.organizationId } }, include: { batch: true, _count: { select: { attendance: true } } } });
  if (!s) throw new NotFoundError("Session not found");
  const who = await assertCanTeach(user, s.batch, s.instructorId);
  if (d.action !== "TOPIC" && who !== "admin") throw new AuthorizationError("Ask a branch admin to cancel or reschedule a class");
  if (d.action !== "TOPIC" && !d.reason) throw new ValidationError({ reason: ["Give a reason"] });
  if (d.action !== "TOPIC" && s._count.attendance > 0) throw new ConflictError("Attendance is already marked for this class");

  await transaction(async (tx) => {
    let data: Prisma.ClassSessionUpdateInput = {};
    if (d.action === "TOPIC") data = { topic: d.topic ?? null };
    if (d.action === "CANCEL") data = { status: "CANCELLED" as ClassSessionStatus };
    if (d.action === "RESCHEDULE") {
      if (!d.sessionDate) throw new ValidationError({ sessionDate: ["Choose the new date"] });
      const start = d.startTime ? toTime(d.startTime) : s.startTime;
      const end = d.endTime ? toTime(d.endTime) : s.endTime;
      data = { sessionDate: parseDateOnly(d.sessionDate), startTime: start, endTime: end, status: "SCHEDULED" };
    }
    await tx.classSession.update({ where: { id: sessionId }, data });
    if (d.action === "RESCHEDULE") await renumber(tx, s.batchId);
    await writeAudit(tx, {
      userId: user.id, branchId: s.branchId, entityType: "class_session", entityId: sessionId, action: d.action,
      oldValues: { sessionDate: isoDate(s.sessionDate), status: s.status, topic: s.topic }, newValues: { ...d }, reason: d.reason,
    });
  });
  return s.batchId;
}

// ───────────────────────── Attendance & reports ─────────────────────────

export async function getSession(user: CurrentUser, id: string) {
  assertId(id);
  const s = await prisma.classSession.findFirst({
    where: { AND: [{ id }, { batch: await batchScopeWhere(user) }] },
    include: {
      branch: { select: { branchName: true } },
      batch: { include: { course: { select: { courseName: true } }, instructor: { include: { user: { select: { fullName: true } } } } } },
      instructor: { include: { user: { select: { fullName: true } } } },
      attendance: { include: { marker: { select: { fullName: true } }, report: true } },
    },
  });
  if (!s) throw new NotFoundError("Session not found");
  const date = s.sessionDate;
  const members = await prisma.batchStudent.findMany({
    where: {
      batchId: s.batchId,
      joinedAt: { lte: date },
      OR: [{ leftAt: null }, { leftAt: { gte: date } }],
      enrolment: { status: { in: ["ACTIVE", "ON_HOLD", "COMPLETED"] } },
    },
    include: {
      student: { select: { id: true, fullName: true, studentCode: true, parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true } } } } } },
      enrolment: { select: { id: true, package: { select: { totalSessions: true } } } },
    },
    orderBy: { student: { fullName: "asc" } },
  });
  // Anyone already marked stays on the list even if they have since left.
  const markedOnly = s.attendance.filter((a) => !members.some((m) => m.enrolmentId === a.enrolmentId)).map((a) => a.enrolmentId);
  const extra = markedOnly.length
    ? await prisma.batchStudent.findMany({
        where: { batchId: s.batchId, enrolmentId: { in: markedOnly } },
        include: {
          student: { select: { id: true, fullName: true, studentCode: true, parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true } } } } } },
          enrolment: { select: { id: true, package: { select: { totalSessions: true } } } },
        },
      })
    : [];
  const roster = [...members, ...extra].map((m) => ({ ...m, record: s.attendance.find((a) => a.enrolmentId === m.enrolmentId) ?? null }));
  const ids = roster.map((r) => r.enrolmentId);
  const progress = ids.length
    ? await prisma.$queryRaw<{ enrolment_id: string; completed_sessions: number }[]>`
        SELECT enrolment_id, completed_sessions::int FROM enrolment_progress WHERE enrolment_id = ANY(${ids}::uuid[])`
    : [];
  let canMark = false;
  let isAdmin = false;
  try {
    isAdmin = (await assertCanTeach(user, s.batch, s.instructorId)) === "admin";
    canMark = true;
  } catch {}
  return { ...s, roster, canMark, isAdmin, progress: new Map(progress.map((p) => [p.enrolment_id, p.completed_sessions])) };
}

/**
 * Marks attendance for a session (fields att_<enrolmentId>). Changing a saved mark is a correction:
 * it needs a reason and is written to the audit log. The session becomes COMPLETED.
 */
export async function markAttendance(user: CurrentUser, sessionId: string, input: Record<string, string>) {
  assertId(sessionId);
  const s = await getSession(user, sessionId);
  if (!s.canMark) throw new AuthorizationError("Only the batch's instructor or a branch admin can mark attendance");
  if (s.status === "CANCELLED") throw new ConflictError("This class was cancelled");
  if (isoDate(s.sessionDate) > todayIst()) throw new ConflictError("Attendance can be marked on or after the class date");
  if (!s.roster.length) throw new ConflictError("No students were in this batch on the class date");
  const reason = input.correctionReason?.trim() || undefined;
  const topic = input.topic?.trim() || undefined;

  const changes: { enrolmentId: string; studentId: string; status: AttendanceStatus; existing: (typeof s.roster)[number]["record"] }[] = [];
  for (const r of s.roster) {
    const v = input[`att_${r.enrolmentId}`];
    if (!v) continue;
    if (!ATTENDANCE_STATUSES.some((a) => a.id === v)) throw new ValidationError({ [`att_${r.enrolmentId}`]: ["Choose a status"] });
    if (r.record?.attendance === v) continue;
    changes.push({ enrolmentId: r.enrolmentId, studentId: r.student.id, status: v as AttendanceStatus, existing: r.record });
  }
  const corrections = changes.filter((c) => c.existing);
  if (corrections.length && !reason) throw new ValidationError({ correctionReason: ["Give a reason for changing saved attendance"] });
  const unmarked = s.roster.filter((r) => !r.record && !input[`att_${r.enrolmentId}`]);
  if (unmarked.length) throw new ValidationError({ attendance: [`Mark every student (${unmarked.length} left)`] });

  await transaction(async (tx) => {
    for (const c of changes) {
      if (c.existing) {
        await tx.sessionAttendance.update({
          where: { id: c.existing.id },
          data: { attendance: c.status, markedBy: user.id, markedAt: new Date(), correctionReason: reason },
        });
        await writeAudit(tx, {
          userId: user.id, branchId: s.branchId, entityType: "session_attendance", entityId: c.existing.id, action: "CORRECT",
          oldValues: { attendance: c.existing.attendance }, newValues: { attendance: c.status }, reason,
        });
      } else {
        await tx.sessionAttendance.create({ data: { classSessionId: sessionId, studentId: c.studentId, enrolmentId: c.enrolmentId, attendance: c.status, markedBy: user.id } });
      }
    }
    await tx.classSession.update({ where: { id: sessionId }, data: { status: "COMPLETED", ...(topic ? { topic } : {}) } });
    if (!s.attendance.length) {
      await writeAudit(tx, { userId: user.id, branchId: s.branchId, entityType: "class_session", entityId: sessionId, action: "MARK_ATTENDANCE", newValues: { marked: changes.length } });
    }
  });
  return { batchId: s.batchId, corrected: corrections.length };
}

const reportSchema = z.object({
  topic: optText(200),
  description: reqText(4000, "What was covered"),
  skillsLearned: optText(2000),
  homework: optText(2000),
});

/** Saves the class report for every present student, with optional per-student remarks (remark_<enrolmentId>). */
export async function saveSessionReport(user: CurrentUser, sessionId: string, input: Record<string, string>) {
  const d = parseOrThrow(reportSchema, input);
  const s = await getSession(user, sessionId);
  if (!s.canMark) throw new AuthorizationError();
  const present = s.attendance.filter((a) => a.attendance === "PRESENT");
  if (!present.length) throw new ConflictError("Mark attendance first; reports are shared with present students");
  await transaction(async (tx) => {
    for (const a of present) {
      const remarks = input[`remark_${a.enrolmentId}`]?.trim() || null;
      const data = { topic: d.topic ?? s.topic, description: d.description, skillsLearned: d.skillsLearned ?? null, homework: d.homework ?? null, instructorRemarks: remarks };
      await tx.sessionReport.upsert({ where: { attendanceId: a.id }, create: { attendanceId: a.id, createdBy: user.id, ...data }, update: data });
    }
    if (d.topic) await tx.classSession.update({ where: { id: sessionId }, data: { topic: d.topic } });
    for (const a of present) {
      const r = s.roster.find((x) => x.enrolmentId === a.enrolmentId);
      if (!r) continue;
      await notify(tx, {
        userIds: await parentUsersOf(tx, r.student.id, false),
        branchId: s.branchId,
        title: `New class report for ${r.student.fullName}`,
        message: `${s.batch.batchName}, class ${s.sessionNumber}: ${d.topic ?? s.topic ?? d.description.slice(0, 80)}`,
        type: "CLASS_REPORT",
        link: `/parent/children/${r.student.id}`,
        dedupeKey: `report:${a.id}`,
      });
    }
  });
  return s.batchId;
}

// ───────────────────────── Timetable & dashboards ─────────────────────────

export async function sessionsBetween(user: CurrentUser, from: string, to: string, f: { branchId?: string; mine?: boolean } = {}) {
  const and: Prisma.ClassSessionWhereInput[] = [
    { batch: await batchScopeWhere(user) },
    { sessionDate: { gte: parseDateOnly(from), lte: parseDateOnly(to) } },
  ];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.mine) {
    const ins = await instructorOf(user);
    and.push(ins ? { instructorId: ins.id } : { id: "00000000-0000-0000-0000-000000000000" });
  }
  return prisma.classSession.findMany({
    where: { AND: and },
    orderBy: [{ sessionDate: "asc" }, { startTime: "asc" }],
    include: {
      branch: { select: { branchCode: true } },
      batch: { select: { id: true, batchName: true, course: { select: { courseName: true } }, _count: { select: { students: { where: { leftAt: null } } } } } },
      instructor: { include: { user: { select: { fullName: true } } } },
      _count: { select: { attendance: true } },
    },
  });
}

/** Past classes that were never marked. */
export async function unmarkedSessions(user: CurrentUser, f: { branchId?: string; mine?: boolean } = {}) {
  const and: Prisma.ClassSessionWhereInput[] = [
    { batch: await batchScopeWhere(user) },
    { sessionDate: { lt: parseDateOnly(todayIst()) } },
    { status: "SCHEDULED" },
  ];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.mine) {
    const ins = await instructorOf(user);
    and.push(ins ? { instructorId: ins.id } : { id: "00000000-0000-0000-0000-000000000000" });
  }
  return prisma.classSession.findMany({
    where: { AND: and },
    orderBy: { sessionDate: "desc" },
    take: 50,
    include: { branch: { select: { branchCode: true } }, batch: { select: { batchName: true } }, instructor: { include: { user: { select: { fullName: true } } } } },
  });
}

/** Students in the instructor's batches with their progress. */
export async function instructorStudents(user: CurrentUser) {
  const ins = await instructorOf(user);
  if (!ins) return [];
  const links = await prisma.batchStudent.findMany({
    where: { leftAt: null, batch: { instructorId: ins.id, isActive: true } },
    orderBy: [{ batch: { batchName: "asc" } }, { student: { fullName: "asc" } }],
    include: {
      batch: { select: { id: true, batchName: true } },
      student: { select: { id: true, fullName: true, studentCode: true, parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true } } } } } },
      enrolment: { select: { id: true, package: { select: { packageName: true, totalSessions: true } } } },
    },
  });
  const ids = links.map((l) => l.enrolmentId);
  const progress = ids.length
    ? await prisma.$queryRaw<{ enrolment_id: string; completed_sessions: number; progress_percentage: Prisma.Decimal; learning_hours: Prisma.Decimal }[]>`
        SELECT enrolment_id, completed_sessions::int, progress_percentage, learning_hours FROM enrolment_progress WHERE enrolment_id = ANY(${ids}::uuid[])`
    : [];
  const att = ids.length
    ? await prisma.sessionAttendance.groupBy({ by: ["enrolmentId", "attendance"], where: { enrolmentId: { in: ids }, classSession: { status: "COMPLETED" } }, _count: true })
    : [];
  return links.map((l) => {
    const p = progress.find((x) => x.enrolment_id === l.enrolmentId);
    const mine = att.filter((a) => a.enrolmentId === l.enrolmentId);
    const total = mine.reduce((s, a) => s + a._count, 0);
    const present = mine.find((a) => a.attendance === "PRESENT")?._count ?? 0;
    return {
      ...l,
      completed: p?.completed_sessions ?? 0,
      pct: Number(p?.progress_percentage ?? 0),
      hours: Number(p?.learning_hours ?? 0),
      attendanceRate: total ? Math.round((present / total) * 100) : null,
    };
  });
}
