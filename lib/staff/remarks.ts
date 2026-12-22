import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { AuthorizationError, NotFoundError, assertId, parseOrThrow } from "@/lib/errors";
import { branchScope, branchWhere, type CurrentUser } from "@/lib/permissions";
import { reqText } from "@/lib/validation/common";

/**
 * Admin-only remarks about trainers (instructors).
 *
 * Visible to Super Admins and to Branch Admins of the trainer's home branch. Never read by the
 * instructor or parent portals, and an admin never sees remarks written about themselves.
 */

export const REMARK_CATEGORIES = {
  GENERAL: { label: "General", tone: "bg-slate-100 text-slate-700" },
  APPRECIATION: { label: "Appreciation", tone: "bg-emerald-50 text-emerald-700" },
  IMPROVEMENT: { label: "Needs improvement", tone: "bg-amber-50 text-amber-700" },
  CONCERN: { label: "Concern", tone: "bg-rose-50 text-rose-700" },
} as const;
export type RemarkCategory = keyof typeof REMARK_CATEGORIES;

const REMARK_ROLES = ["BRANCH_ADMIN" as const];

function canSee(user: CurrentUser, branchId: string) {
  const scope = branchScope(user, REMARK_ROLES);
  return scope === "ALL" || scope.includes(branchId);
}

/** Remarks for the given instructors, newest first, grouped by instructor id. */
export async function remarksByInstructor(user: CurrentUser, instructorIds: string[]) {
  const result = new Map<string, Awaited<ReturnType<typeof query>>>();
  if (instructorIds.length === 0) return result;
  const rows = await query(user, instructorIds);
  for (const r of rows) {
    const list = result.get(r.instructorId) ?? [];
    list.push(r);
    result.set(r.instructorId, list);
  }
  return result;
}

function query(user: CurrentUser, instructorIds: string[]) {
  return prisma.instructorRemark.findMany({
    where: {
      instructorId: { in: instructorIds },
      instructor: { userId: { not: user.id } },
      ...branchWhere(user, REMARK_ROLES),
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, instructorId: true, category: true, remark: true, createdAt: true, authorId: true,
      author: { select: { fullName: true } },
    },
  });
}

async function loadInstructor(user: CurrentUser, instructorId: string) {
  assertId(instructorId);
  const instructor = await prisma.instructor.findUnique({
    where: { id: instructorId },
    select: { id: true, branchId: true, userId: true, branch: { select: { organizationId: true } } },
  });
  if (!instructor || instructor.branch.organizationId !== user.organizationId) throw new NotFoundError("Trainer not found");
  if (!canSee(user, instructor.branchId)) throw new AuthorizationError("Only admins of this trainer's branch can manage remarks");
  if (instructor.userId === user.id) throw new AuthorizationError("You cannot add remarks about yourself");
  return instructor;
}

const remarkSchema = z.object({
  category: z.enum(Object.keys(REMARK_CATEGORIES) as [RemarkCategory, ...RemarkCategory[]], "Choose a category"),
  remark: reqText(2000, "Remark"),
});

export async function addInstructorRemark(user: CurrentUser, instructorId: string, input: unknown) {
  const instructor = await loadInstructor(user, instructorId);
  const data = parseOrThrow(remarkSchema, input);
  await transaction(async (tx) => {
    const created = await tx.instructorRemark.create({
      data: { instructorId, branchId: instructor.branchId, authorId: user.id, ...data },
    });
    await writeAudit(tx, {
      userId: user.id, branchId: instructor.branchId, entityType: "instructor_remark", entityId: created.id,
      action: "CREATE", newValues: { instructorId, category: data.category, remark: data.remark },
    });
  });
}

/** The author or a Super Admin may delete a remark. The audit log keeps its text. */
export async function deleteInstructorRemark(user: CurrentUser, remarkId: string) {
  assertId(remarkId);
  const remark = await prisma.instructorRemark.findUnique({ where: { id: remarkId } });
  if (!remark) throw new NotFoundError("Remark not found");
  await loadInstructor(user, remark.instructorId);
  if (!user.isSuperAdmin && remark.authorId !== user.id) throw new AuthorizationError("Only the author or a Super Admin can delete this remark");
  await transaction(async (tx) => {
    await tx.instructorRemark.delete({ where: { id: remarkId } });
    await writeAudit(tx, {
      userId: user.id, branchId: remark.branchId, entityType: "instructor_remark", entityId: remark.id,
      action: "DELETE", oldValues: { instructorId: remark.instructorId, category: remark.category, remark: remark.remark, authorId: remark.authorId },
    });
  });
}
