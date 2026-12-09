import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { parseDateOnly, todayIst } from "@/lib/dates";
import { ConflictError, NotFoundError, assertId, parseOrThrow } from "@/lib/errors";
import { summarizeInstallments } from "@/lib/billing/service";
import { ADMISSION_MANAGERS, assertBranchAccess, type CurrentUser } from "@/lib/permissions";
import { hashPassword, temporaryPassword } from "@/lib/staff/service";
import { z } from "zod";

// ───────────────────────── Admin: parent logins ─────────────────────────

const loginSchema = z.object({ email: z.email("Enter a valid email").max(255).transform((s) => s.toLowerCase().trim()) });

/**
 * Gives a linked parent a portal login (or a new temporary password if they have one).
 * Only for a parent actually linked to this student, by an admin of the student's branch.
 */
export async function createParentLogin(user: CurrentUser, studentId: string, parentId: string, input: unknown) {
  assertId(studentId, parentId);
  const link = await prisma.parentStudent.findFirst({
    where: { studentId, parentId, student: { organizationId: user.organizationId } },
    include: { parent: { include: { user: true } }, student: { include: { branch: { select: { branchName: true } } } } },
  });
  if (!link) throw new NotFoundError("This parent is not linked to the student");
  await assertBranchAccess(user, link.student.branchId, ADMISSION_MANAGERS);
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);

  if (link.parent.user) {
    const existing = link.parent.user;
    await transaction(async (tx) => {
      await tx.user.update({ where: { id: existing.id }, data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null, isActive: true } });
      await ensureParentRole(tx, existing.id, link.student.branchId);
      await writeAudit(tx, { userId: user.id, branchId: link.student.branchId, entityType: "user", entityId: existing.id, action: "RESET_PASSWORD", newValues: { parentId } });
    });
    return { email: existing.email, password, reset: true, ...shareInfo(link) };
  }

  const { email } = parseOrThrow(loginSchema, input);
  const taken = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (taken) throw new ConflictError("This email is already used by another login");
  await transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        fullName: link.parent.parentName, email, phone: link.parent.phone, passwordHash, mustChangePassword: true,
        branchRoles: { create: { branchId: link.student.branchId, role: "PARENT" } },
      },
    });
    await tx.parent.update({ where: { id: parentId }, data: { userId: u.id, email: link.parent.email ?? email } });
    await writeAudit(tx, { userId: user.id, branchId: link.student.branchId, entityType: "user", entityId: u.id, action: "CREATE", newValues: { role: "PARENT", parentId, email } });
  });
  return { email, password, reset: false, ...shareInfo(link) };
}

/** Who the login details go to (for the WhatsApp share message). */
function shareInfo(link: { parent: { parentName: string; phone: string }; student: { fullName: string; branch: { branchName: string } } }) {
  return { parentName: link.parent.parentName, phone: link.parent.phone, studentName: link.student.fullName, branchName: link.student.branch.branchName };
}

async function ensureParentRole(tx: Prisma.TransactionClient, userId: string, branchId: string) {
  await tx.userBranchRole.upsert({
    where: { userId_branchId_role: { userId, branchId, role: "PARENT" } },
    create: { userId, branchId, role: "PARENT" },
    update: {},
  });
}

// ───────────────────────── Parent portal queries (always scoped to the signed-in parent) ─────────────────────────

export async function parentOf(user: CurrentUser) {
  return prisma.parent.findUnique({ where: { userId: user.id } });
}

/** Children linked to the signed-in parent, with progress, batch, next class and (if allowed) fees. */
export async function myChildren(user: CurrentUser) {
  const parent = await parentOf(user);
  if (!parent) return [];
  const links = await prisma.parentStudent.findMany({
    where: { parentId: parent.id },
    orderBy: { student: { fullName: "asc" } },
    include: {
      student: {
        include: {
          branch: { select: { branchName: true, phone: true, email: true, address: true } },
          gradeGroup: { select: { name: true } },
          enrolments: {
            where: { status: { in: ["ACTIVE", "ON_HOLD", "COMPLETED"] } },
            orderBy: { startDate: "desc" },
            include: {
              package: { include: { course: { select: { courseName: true } } } },
              batchLinks: {
                where: { leftAt: null },
                include: { batch: { include: { instructor: { include: { user: { select: { fullName: true } } } } } } },
              },
            },
          },
        },
      },
    },
  });
  const enrolmentIds = links.flatMap((l) => l.student.enrolments.map((e) => e.id));
  const progress = enrolmentIds.length
    ? await prisma.$queryRaw<{ enrolment_id: string; completed_sessions: number; progress_percentage: Prisma.Decimal; learning_hours: Prisma.Decimal; total_sessions: number }[]>`
        SELECT enrolment_id, completed_sessions::int, progress_percentage, learning_hours, total_sessions FROM enrolment_progress WHERE enrolment_id = ANY(${enrolmentIds}::uuid[])`
    : [];
  const batchIds = links.flatMap((l) => l.student.enrolments.flatMap((e) => e.batchLinks.map((b) => b.batchId)));
  const today = parseDateOnly(todayIst());
  const nextClasses = batchIds.length
    ? await prisma.classSession.findMany({
        where: { batchId: { in: batchIds }, status: "SCHEDULED", sessionDate: { gte: today } },
        orderBy: [{ sessionDate: "asc" }, { startTime: "asc" }],
        distinct: ["batchId"],
        select: { batchId: true, sessionDate: true, startTime: true, endTime: true },
      })
    : [];
  return links.map((l) => ({
    ...l,
    enrolments: l.student.enrolments.map((e) => {
      const p = progress.find((x) => x.enrolment_id === e.id);
      const batch = e.batchLinks[0]?.batch ?? null;
      return {
        ...e,
        batch,
        nextClass: batch ? (nextClasses.find((n) => n.batchId === batch.id) ?? null) : null,
        completed: p?.completed_sessions ?? 0,
        pct: Number(p?.progress_percentage ?? 0),
        hours: Number(p?.learning_hours ?? 0),
      };
    }),
  }));
}

/** One child's detail: class history with attendance and reports. Throws unless the child is linked to this parent. */
export async function myChild(user: CurrentUser, studentId: string) {
  assertId(studentId);
  const children = await myChildren(user);
  const child = children.find((c) => c.studentId === studentId);
  if (!child) throw new NotFoundError("Student not found");
  const enrolmentIds = child.enrolments.map((e) => e.id);
  const attendance = enrolmentIds.length
    ? await prisma.sessionAttendance.findMany({
        where: { enrolmentId: { in: enrolmentIds } },
        orderBy: { classSession: { sessionDate: "desc" } },
        take: 100,
        include: {
          report: true,
          classSession: { select: { sessionDate: true, sessionNumber: true, topic: true, status: true, startTime: true, batch: { select: { batchName: true } } } },
        },
      })
    : [];
  return { ...child, attendance };
}

/** Fees for children whose finance the parent may see. Children without permission are listed with `hidden`. */
export async function myFees(user: CurrentUser) {
  const parent = await parentOf(user);
  if (!parent) return [];
  const links = await prisma.parentStudent.findMany({
    where: { parentId: parent.id },
    orderBy: { student: { fullName: "asc" } },
    include: { student: { select: { id: true, fullName: true, studentCode: true, branch: { select: { branchName: true, phone: true } } } } },
  });
  const visible = links.filter((l) => l.canViewFinance).map((l) => l.studentId);
  const enrolments = visible.length
    ? await prisma.enrolment.findMany({
        where: { studentId: { in: visible }, status: { not: "CANCELLED" } },
        orderBy: { startDate: "desc" },
        include: {
          package: { include: { course: { select: { courseName: true } } } },
          installments: { include: { allocations: { include: { payment: { select: { status: true } } } } } },
          payments: {
            where: { status: { in: ["SUCCESS", "REFUNDED"] } },
            orderBy: { paymentDate: "desc" },
            include: { receipt: { select: { id: true, receiptNumber: true } }, refunds: { select: { amount: true } } },
          },
        },
      })
    : [];
  return links.map((l) => ({
    student: l.student,
    hidden: !l.canViewFinance,
    enrolments: enrolments.filter((e) => e.studentId === l.studentId).map((e) => ({ ...e, schedule: summarizeInstallments(e.installments) })),
  }));
}

/** Upcoming classes for the parent's children over the next `days` days. */
export async function myTimetable(user: CurrentUser, days = 14) {
  const children = await myChildren(user);
  const batchToChild = new Map<string, string[]>();
  for (const c of children)
    for (const e of c.enrolments)
      if (e.batch && e.status === "ACTIVE") batchToChild.set(e.batch.id, [...(batchToChild.get(e.batch.id) ?? []), c.student.fullName]);
  if (!batchToChild.size) return [];
  const today = parseDateOnly(todayIst());
  const sessions = await prisma.classSession.findMany({
    where: { batchId: { in: [...batchToChild.keys()] }, sessionDate: { gte: today, lte: new Date(today.getTime() + days * 86_400_000) } },
    orderBy: [{ sessionDate: "asc" }, { startTime: "asc" }],
    include: { batch: { select: { batchName: true, course: { select: { courseName: true } } } }, branch: { select: { branchName: true } }, instructor: { include: { user: { select: { fullName: true } } } } },
  });
  return sessions.map((s) => ({ ...s, children: batchToChild.get(s.batchId) ?? [] }));
}
