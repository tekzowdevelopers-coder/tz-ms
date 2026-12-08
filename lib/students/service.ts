import "server-only";
import { Prisma, type StudentStatus } from "@prisma/client";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { parseDateOnly, todayIst } from "@/lib/dates";
import { ConflictError, NotFoundError, assertId, parseOrThrow, ValidationError } from "@/lib/errors";
import { toJson } from "@/lib/leads/service";
import { ADMISSION_MANAGERS, STUDENT_VIEWERS, assertBranchAccess, branchScope, type CurrentUser } from "@/lib/permissions";
import { nextSequence, pad } from "@/lib/sequences";
import {
  newStudentSchema,
  parentLinkSchema,
  parentLinkUpdateSchema,
  parentUpdateSchema,
  studentFieldsSchema,
  studentUpdateSchema,
} from "@/lib/validation/student";

type Tx = Prisma.TransactionClient;
type ParentLinkInput = z.output<typeof parentLinkSchema>;
type StudentFields = z.output<typeof studentFieldsSchema>;
export const PAGE_SIZE = 20;

export function studentScopeWhere(user: CurrentUser, roles = STUDENT_VIEWERS): Prisma.StudentWhereInput {
  const scope = branchScope(user, roles);
  return scope === "ALL" ? { organizationId: user.organizationId } : { branchId: { in: scope } };
}

// ───────────────────────── Queries ─────────────────────────

export async function listStudents(user: CurrentUser, f: { q?: string; status?: StudentStatus; branchId?: string; page?: number }) {
  const and: Prisma.StudentWhereInput[] = [studentScopeWhere(user)];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.status) and.push({ status: f.status });
  if (f.q) {
    const q = f.q.trim();
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { fullName: { contains: q, mode: "insensitive" } },
        { studentCode: { contains: q, mode: "insensitive" } },
        { schoolName: { contains: q, mode: "insensitive" } },
        { parents: { some: { parent: { parentName: { contains: q, mode: "insensitive" } } } } },
        ...(digits.length >= 4 ? [{ parents: { some: { parent: { phone: { contains: digits } } } } }] : []),
      ],
    });
  }
  const where = { AND: and };
  const page = f.page ?? 1;
  const [total, students] = await Promise.all([
    prisma.student.count({ where }),
    prisma.student.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        branch: { select: { branchName: true } },
        gradeGroup: { select: { name: true } },
        parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true } } } },
      },
    }),
  ]);
  return { total, students, page, pageSize: PAGE_SIZE };
}

export async function getStudent(user: CurrentUser, id: string) {
  assertId(id);
  const student = await prisma.student.findUnique({
    where: { id },
    include: {
      branch: { select: { id: true, branchName: true, branchCode: true, phone: true } },
      gradeGroup: { select: { id: true, name: true } },
      parents: {
        orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        include: { parent: true },
      },
      convertedFrom: { select: { id: true, leadNumber: true, createdAt: true, source: true } },
      enrolments: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true, enrolmentNumber: true, status: true, startDate: true, expectedEndDate: true, finalFee: true,
          package: { select: { packageName: true, totalSessions: true, course: { select: { courseName: true } } } },
        },
      },
      _count: { select: { enrolments: true } },
    },
  });
  if (!student || student.organizationId !== user.organizationId) throw new NotFoundError("Student not found");
  await assertBranchAccess(user, student.branchId, STUDENT_VIEWERS);
  return student;
}

export type ParentMatch = { id: string; parentName: string; phone: string; children: string[]; otherChildren: number };

/** Parents with this phone. Only children the user can see are named; others are counted. */
export async function findParentMatches(user: CurrentUser, phone: string, db: Tx | typeof prisma = prisma): Promise<ParentMatch[]> {
  const parents = await db.parent.findMany({
    where: { phone },
    include: { children: { include: { student: { select: { fullName: true, organizationId: true, branchId: true } } } } },
    take: 10,
  });
  const scope = branchScope(user, STUDENT_VIEWERS);
  const visible = (s: { organizationId: string; branchId: string }) =>
    s.organizationId === user.organizationId && (scope === "ALL" || scope.includes(s.branchId));
  return parents.map((p) => {
    const seen = p.children.filter((c) => visible(c.student));
    return { id: p.id, parentName: p.parentName, phone: p.phone, children: seen.map((c) => c.student.fullName), otherChildren: p.children.length - seen.length };
  });
}

/** Students the user can see who are linked to a parent with this phone (to avoid duplicate profiles). */
export async function findStudentMatches(user: CurrentUser, phone: string) {
  return prisma.student.findMany({
    where: { AND: [studentScopeWhere(user, ADMISSION_MANAGERS), { parents: { some: { parent: { phone } } } }] },
    select: { id: true, fullName: true, studentCode: true, status: true, branch: { select: { branchName: true } } },
    take: 10,
  });
}

// ───────────────────────── Building blocks (inside a transaction) ─────────────────────────

export async function createStudentRecord(tx: Tx, user: CurrentUser, branchId: string, f: StudentFields) {
  const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { branchCode: true } });
  const year = todayIst().slice(0, 4);
  const studentCode = `${branch.branchCode}-${year}-${pad(await nextSequence(tx, `student:${branchId}:${year}`), 4)}`;
  const student = await tx.student.create({
    data: {
      organizationId: user.organizationId,
      branchId,
      studentCode,
      fullName: f.fullName,
      dateOfBirth: f.dateOfBirth ? parseDateOnly(f.dateOfBirth) : null,
      schoolName: f.schoolName ?? null,
      gradeGroupId: f.gradeGroupId ?? null,
      admissionDate: parseDateOnly(f.admissionDate ?? todayIst()),
    },
  });
  await writeAudit(tx, { userId: user.id, branchId, entityType: "student", entityId: student.id, action: "CREATE", newValues: toJson({ studentCode, ...f }) });
  return student;
}

/**
 * Returns the parent to link: an existing one (checked), or a newly created record.
 * In auto mode, a phone that matches existing parents raises a ConflictError so the user can choose.
 */
export async function resolveParent(tx: Tx, user: CurrentUser, p: ParentLinkInput) {
  if (p.parentMode === "EXISTING") {
    const parent = await tx.parent.findUnique({
      where: { id: p.existingParentId! },
      include: { children: { select: { student: { select: { organizationId: true, branchId: true } } } } },
    });
    const scope = branchScope(user, ADMISSION_MANAGERS);
    const knownByPhone = parent && p.parentPhone && parent.phone === p.parentPhone;
    const linkedInScope = parent?.children.some(
      (c) => c.student.organizationId === user.organizationId && (scope === "ALL" || scope.includes(c.student.branchId)),
    );
    if (!parent || !(knownByPhone || linkedInScope)) throw new ValidationError({ existingParentId: ["Choose a parent from the list"] });
    return parent.id;
  }
  if (p.parentMode === "" && p.parentPhone) {
    const matches = await findParentMatches(user, p.parentPhone, tx);
    if (matches.length) {
      throw new ConflictError("A parent with this phone number already exists. Link them, or create a new parent record.", {
        kind: "parent-matches",
        items: matches,
      });
    }
  }
  const parent = await tx.parent.create({
    data: { parentName: p.parentName!, phone: p.parentPhone!, email: p.parentEmail ?? null, address: p.parentAddress ?? null },
  });
  return parent.id;
}

export async function linkParentTx(
  tx: Tx,
  user: CurrentUser,
  student: { id: string; branchId: string },
  parentId: string,
  opts: { relationship: string; isPrimary?: boolean; canViewFinance?: boolean },
) {
  const existing = await tx.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId: student.id } } });
  if (existing) throw new ConflictError("This parent is already linked to the student");
  const hasPrimary = await tx.parentStudent.count({ where: { studentId: student.id, isPrimary: true } });
  const isPrimary = !hasPrimary || Boolean(opts.isPrimary);
  if (isPrimary && hasPrimary) await tx.parentStudent.updateMany({ where: { studentId: student.id }, data: { isPrimary: false } });
  await tx.parentStudent.create({
    data: { parentId, studentId: student.id, relationship: opts.relationship, isPrimary, canViewFinance: opts.canViewFinance ?? true },
  });
  await writeAudit(tx, {
    userId: user.id, branchId: student.branchId, entityType: "student", entityId: student.id, action: "LINK_PARENT",
    newValues: { parentId, relationship: opts.relationship, isPrimary },
  });
}

// ───────────────────────── Commands ─────────────────────────

/** Direct admission without an enquiry: student + first parent. */
export async function createStudent(user: CurrentUser, input: Record<string, unknown>) {
  const s = parseOrThrow(newStudentSchema, input);
  const p = parseOrThrow(parentLinkSchema, input);
  await assertBranchAccess(user, s.branchId, ADMISSION_MANAGERS);
  return transaction(async (tx) => {
    const parentId = await resolveParent(tx, user, p);
    const student = await createStudentRecord(tx, user, s.branchId, s);
    await linkParentTx(tx, user, student, parentId, { relationship: p.relationship, isPrimary: true, canViewFinance: p.canViewFinance ?? true });
    return { id: student.id, studentCode: student.studentCode };
  });
}

export async function updateStudent(user: CurrentUser, id: string, input: unknown) {
  assertId(id);
  const data = parseOrThrow(studentUpdateSchema, input);
  const student = await prisma.student.findUnique({ where: { id } });
  if (!student || student.organizationId !== user.organizationId) throw new NotFoundError("Student not found");
  await assertBranchAccess(user, student.branchId, ADMISSION_MANAGERS);
  const next = {
    fullName: data.fullName,
    dateOfBirth: data.dateOfBirth ? parseDateOnly(data.dateOfBirth) : null,
    schoolName: data.schoolName ?? null,
    gradeGroupId: data.gradeGroupId ?? null,
    admissionDate: data.admissionDate ? parseDateOnly(data.admissionDate) : null,
    status: data.status,
  };
  await transaction(async (tx) => {
    await tx.student.update({ where: { id }, data: next });
    await writeAudit(tx, {
      userId: user.id, branchId: student.branchId, entityType: "student", entityId: id, action: "UPDATE",
      oldValues: toJson(Object.fromEntries(Object.keys(next).map((k) => [k, student[k as keyof typeof student] ?? null]))),
      newValues: toJson(next),
    });
  });
}

async function loadStudentForWrite(user: CurrentUser, id: string, parentId?: string) {
  assertId(id, ...(parentId ? [parentId] : []));
  const student = await prisma.student.findUnique({ where: { id }, select: { id: true, branchId: true, organizationId: true } });
  if (!student || student.organizationId !== user.organizationId) throw new NotFoundError("Student not found");
  await assertBranchAccess(user, student.branchId, ADMISSION_MANAGERS);
  return student;
}

export async function linkParent(user: CurrentUser, studentId: string, input: unknown) {
  const p = parseOrThrow(parentLinkSchema, input);
  const student = await loadStudentForWrite(user, studentId);
  await transaction(async (tx) => {
    const parentId = await resolveParent(tx, user, p);
    await linkParentTx(tx, user, student, parentId, p);
  });
}

export async function updateParentLink(user: CurrentUser, studentId: string, parentId: string, input: unknown) {
  const data = parseOrThrow(parentLinkUpdateSchema, input);
  const student = await loadStudentForWrite(user, studentId, parentId);
  await transaction(async (tx) => {
    const link = await tx.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId } } });
    if (!link) throw new NotFoundError("Parent link not found");
    if (link.isPrimary && !data.isPrimary) throw new ConflictError("Make another parent primary instead of removing the primary flag");
    if (data.isPrimary && !link.isPrimary) await tx.parentStudent.updateMany({ where: { studentId }, data: { isPrimary: false } });
    await tx.parentStudent.update({ where: { parentId_studentId: { parentId, studentId } }, data });
    await writeAudit(tx, {
      userId: user.id, branchId: student.branchId, entityType: "student", entityId: studentId, action: "UPDATE_PARENT_LINK",
      oldValues: { parentId, relationship: link.relationship, isPrimary: link.isPrimary, canViewFinance: link.canViewFinance },
      newValues: { parentId, ...data },
    });
  });
}

export async function unlinkParent(user: CurrentUser, studentId: string, parentId: string) {
  const student = await loadStudentForWrite(user, studentId, parentId);
  await transaction(async (tx) => {
    const links = await tx.parentStudent.findMany({ where: { studentId }, orderBy: { createdAt: "asc" } });
    const link = links.find((l) => l.parentId === parentId);
    if (!link) throw new NotFoundError("Parent link not found");
    if (links.length === 1) throw new ConflictError("A student must have at least one linked parent");
    await tx.parentStudent.delete({ where: { parentId_studentId: { parentId, studentId } } });
    if (link.isPrimary) {
      const next = links.find((l) => l.parentId !== parentId)!;
      await tx.parentStudent.update({ where: { parentId_studentId: { parentId: next.parentId, studentId } }, data: { isPrimary: true } });
    }
    await writeAudit(tx, {
      userId: user.id, branchId: student.branchId, entityType: "student", entityId: studentId, action: "UNLINK_PARENT",
      oldValues: { parentId, relationship: link.relationship, isPrimary: link.isPrimary },
    });
  });
}

/** Edits a parent's contact details. Allowed when the parent is linked to a student the user manages. */
export async function updateParent(user: CurrentUser, studentId: string, parentId: string, input: unknown) {
  const data = parseOrThrow(parentUpdateSchema, input);
  const student = await loadStudentForWrite(user, studentId, parentId);
  await transaction(async (tx) => {
    const link = await tx.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId } }, include: { parent: true } });
    if (!link) throw new NotFoundError("Parent link not found");
    const next = { parentName: data.parentName, phone: data.parentPhone, email: data.parentEmail ?? null, address: data.parentAddress ?? null };
    await tx.parent.update({ where: { id: parentId }, data: next });
    const { parentName, phone, email, address } = link.parent;
    await writeAudit(tx, {
      userId: user.id, branchId: student.branchId, entityType: "parent", entityId: parentId, action: "UPDATE",
      oldValues: { parentName, phone, email, address }, newValues: next,
    });
  });
}
