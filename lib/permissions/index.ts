import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { AppRole } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { readSession } from "@/lib/auth/session";
import { passwordVersion } from "@/lib/auth/token";
import { AuthorizationError, NotFoundError } from "@/lib/errors";

export type CurrentUser = {
  id: string;
  fullName: string;
  email: string | null;
  organizationId: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  roles: { branchId: string; branchName: string; role: AppRole }[];
};

export { AuthorizationError };

const STAFF_ROLES: AppRole[] = ["SUPER_ADMIN", "BRANCH_ADMIN", "ACCOUNTANT"];

/** Who may manage enquiries, demos, students and parent links (Super Admin is always included). */
export const ADMISSION_MANAGERS: AppRole[] = ["BRANCH_ADMIN"];
/** Who may view student profiles. */
export const STUDENT_VIEWERS: AppRole[] = ["BRANCH_ADMIN", "ACCOUNTANT"];

/**
 * Loads the signed-in user and their branch roles from the database on every
 * request, so permission changes take effect immediately. Deduplicated per render.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await readSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: { branchRoles: { include: { branch: true } } },
  });
  if (!user || !user.isActive || user.branchRoles.length === 0) return null;
  // A password change or reset invalidates sessions signed for the old password.
  if (session.pwv !== (await passwordVersion(user.passwordHash))) return null;

  const activeRoles = user.branchRoles.filter((r) => r.branch.isActive || r.role === "SUPER_ADMIN");
  if (activeRoles.length === 0) return null;

  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    organizationId: activeRoles[0].branch.organizationId,
    isSuperAdmin: activeRoles.some((r) => r.role === "SUPER_ADMIN"),
    mustChangePassword: user.mustChangePassword,
    roles: activeRoles.map((r) => ({ branchId: r.branchId, branchName: r.branch.branchName, role: r.role })),
  };
});

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export function hasRole(user: CurrentUser, ...roles: AppRole[]) {
  return user.isSuperAdmin || user.roles.some((r) => roles.includes(r.role));
}

/** Redirects away from a portal the user has no role for. */
export async function requirePortal(portal: "admin" | "instructor" | "parent") {
  const user = await requireUser();
  if (user.mustChangePassword) redirect("/account?required=1");
  const allowed =
    portal === "admin"
      ? hasRole(user, ...STAFF_ROLES)
      : portal === "instructor"
        ? user.roles.some((r) => r.role === "INSTRUCTOR")
        : user.roles.some((r) => r.role === "PARENT");
  if (!allowed) redirect(homePathFor(user));
  return user;
}

/**
 * Branch IDs the user may access with any of the given roles.
 * Returns "ALL" for a super admin (organization-wide).
 */
export function branchScope(user: CurrentUser, roles: AppRole[] = STAFF_ROLES): "ALL" | string[] {
  if (user.isSuperAdmin) return "ALL";
  return [...new Set(user.roles.filter((r) => roles.includes(r.role)).map((r) => r.branchId))];
}

/** Prisma `where` fragment restricting a branch-owned table to the user's scope. */
export function branchWhere(user: CurrentUser, roles?: AppRole[]) {
  const scope = branchScope(user, roles);
  return scope === "ALL"
    ? { branch: { organizationId: user.organizationId } }
    : { branchId: { in: scope } };
}

/** Throws unless the user holds one of `roles` at `branchId`. Never trust a client branch_id without this. */
export async function assertBranchAccess(user: CurrentUser, branchId: string, roles: AppRole[] = STAFF_ROLES) {
  if (user.isSuperAdmin) {
    const branch = await prisma.branch.findFirst({
      where: { id: branchId, organizationId: user.organizationId },
      select: { id: true },
    });
    if (!branch) throw new NotFoundError("Branch not found");
    return;
  }
  if (!user.roles.some((r) => r.branchId === branchId && roles.includes(r.role))) {
    throw new AuthorizationError();
  }
}

export function homePathFor(user: CurrentUser) {
  if (hasRole(user, ...STAFF_ROLES)) return "/admin/dashboard";
  if (user.roles.some((r) => r.role === "INSTRUCTOR")) return "/instructor/dashboard";
  return "/parent/dashboard";
}

/** True if the user holds any of the roles at any branch (or is Super Admin). */
export function canAccessAny(user: CurrentUser, roles: AppRole[]) {
  const scope = branchScope(user, roles);
  return scope === "ALL" || scope.length > 0;
}
