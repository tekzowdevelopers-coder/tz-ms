import "server-only";
import type { AppRole } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { branchScope, type CurrentUser } from "@/lib/permissions";

export type Option = { id: string; label: string };

/** Active branches where the user holds one of the roles. */
export async function branchOptions(user: CurrentUser, roles: AppRole[]): Promise<Option[]> {
  const scope = branchScope(user, roles);
  const branches = await prisma.branch.findMany({
    where: { organizationId: user.organizationId, isActive: true, ...(scope === "ALL" ? {} : { id: { in: scope } }) },
    orderBy: { branchName: "asc" },
    select: { id: true, branchName: true },
  });
  return branches.map((b) => ({ id: b.id, label: b.branchName }));
}

export async function gradeGroupOptions(): Promise<Option[]> {
  const groups = await prisma.gradeGroup.findMany({ orderBy: { minimumGrade: "asc" } });
  return groups.map((g) => ({ id: g.id, label: g.name }));
}

export async function courseOptions(user: CurrentUser): Promise<Option[]> {
  const courses = await prisma.course.findMany({
    where: { organizationId: user.organizationId, isActive: true },
    orderBy: { courseName: "asc" },
  });
  return courses.map((c) => ({ id: c.id, label: c.courseName }));
}

const ASSIGNABLE_ROLES: AppRole[] = ["SUPER_ADMIN", "BRANCH_ADMIN", "ACCOUNTANT", "INSTRUCTOR"];

/** Staff who can be assigned an enquiry at a branch: anyone with a staff role there, or a Super Admin. */
export async function staffOptions(organizationId: string, branchIds: string[]): Promise<(Option & { branchIds: string[] })[]> {
  const roles = await prisma.userBranchRole.findMany({
    where: {
      role: { in: ASSIGNABLE_ROLES },
      user: { isActive: true },
      branch: { organizationId },
      OR: [{ branchId: { in: branchIds } }, { role: "SUPER_ADMIN" }],
    },
    select: { userId: true, branchId: true, role: true, user: { select: { fullName: true } } },
  });
  const byUser = new Map<string, Option & { branchIds: string[]; all: boolean }>();
  for (const r of roles) {
    const entry = byUser.get(r.userId) ?? { id: r.userId, label: r.user.fullName, branchIds: [], all: false };
    if (r.role === "SUPER_ADMIN") entry.all = true;
    else entry.branchIds.push(r.branchId);
    byUser.set(r.userId, entry);
  }
  return [...byUser.values()]
    .map(({ all, ...o }) => ({ ...o, branchIds: all ? branchIds : o.branchIds }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function instructorOptions(branchId: string): Promise<Option[]> {
  const roles = await prisma.userBranchRole.findMany({
    where: { branchId, role: "INSTRUCTOR", user: { isActive: true } },
    select: { user: { select: { id: true, fullName: true } } },
    orderBy: { user: { fullName: "asc" } },
  });
  return roles.map((r) => ({ id: r.user.id, label: r.user.fullName }));
}

/** Server-side check that a user may be assigned work at a branch. */
export async function isAssignable(organizationId: string, userId: string, branchId: string) {
  const found = await prisma.userBranchRole.findFirst({
    where: {
      userId,
      user: { isActive: true },
      OR: [
        { branchId, role: { in: ASSIGNABLE_ROLES } },
        { role: "SUPER_ADMIN", branch: { organizationId } },
      ],
    },
    select: { id: true },
  });
  return Boolean(found);
}

export async function isInstructorAt(userId: string, branchId: string) {
  const found = await prisma.userBranchRole.findFirst({
    where: { userId, branchId, role: "INSTRUCTOR", user: { isActive: true } },
    select: { id: true },
  });
  return Boolean(found);
}

/** Instructor rows (not user IDs) teaching at the user's branches, for batch assignment. */
export async function instructorRowOptions(user: CurrentUser): Promise<(Option & { branchId: string })[]> {
  const scope = branchScope(user, ["BRANCH_ADMIN"]);
  const rows = await prisma.instructor.findMany({
    where: { isActive: true, user: { isActive: true }, branch: { organizationId: user.organizationId }, ...(scope === "ALL" ? {} : { branchId: { in: scope } }) },
    include: { user: { select: { fullName: true } }, branch: { select: { branchCode: true } } },
    orderBy: { user: { fullName: "asc" } },
  });
  return rows.map((r) => ({ id: r.id, label: `${r.user.fullName} (${r.branch.branchCode})`, branchId: r.branchId }));
}
