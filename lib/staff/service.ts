import "server-only";
import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import type { AppRole, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { AuthorizationError, ConflictError, NotFoundError, assertId, parseOrThrow } from "@/lib/errors";
import { assertBranchAccess, branchScope, type CurrentUser } from "@/lib/permissions";
import { nextSequence, pad } from "@/lib/sequences";
import { optText, reqText } from "@/lib/validation/common";
import { normalizePhone } from "@/lib/whatsapp";

type Tx = Prisma.TransactionClient;

export const ROLE_LABELS: Record<AppRole, string> = {
  SUPER_ADMIN: "Super Admin",
  BRANCH_ADMIN: "Branch Admin",
  ACCOUNTANT: "Accountant",
  INSTRUCTOR: "Instructor",
  PARENT: "Parent",
};

/** Roles the user may grant. Parents get logins from the student profile, not here. */
export function grantableRoles(user: CurrentUser): AppRole[] {
  return user.isSuperAdmin ? ["SUPER_ADMIN", "BRANCH_ADMIN", "ACCOUNTANT", "INSTRUCTOR"] : ["ACCOUNTANT", "INSTRUCTOR"];
}

function assertGrantable(user: CurrentUser, role: AppRole) {
  if (!grantableRoles(user).includes(role)) throw new AuthorizationError(`You cannot grant the ${ROLE_LABELS[role]} role`);
}

/** Readable temporary password (no look-alike characters). Shown once to the admin, never stored in plain text. */
export function temporaryPassword() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: 12 }, () => chars[randomInt(chars.length)]).join("");
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);

// ───────────────────────── Queries ─────────────────────────

export async function listStaff(user: CurrentUser, f: { branchId?: string; q?: string; role?: AppRole }) {
  const scope = branchScope(user, ["BRANCH_ADMIN"]);
  const branchFilter = scope === "ALL" ? { organizationId: user.organizationId } : { id: { in: scope } };
  return prisma.user.findMany({
    where: {
      branchRoles: {
        some: {
          role: f.role ?? { not: "PARENT" },
          branch: { ...branchFilter, ...(f.branchId ? { id: f.branchId } : {}) },
        },
      },
      ...(f.q
        ? { OR: [{ fullName: { contains: f.q, mode: "insensitive" } }, { email: { contains: f.q, mode: "insensitive" } }, { phone: { contains: f.q } }] }
        : {}),
    },
    orderBy: [{ isActive: "desc" }, { fullName: "asc" }],
    select: {
      id: true, fullName: true, email: true, phone: true, isActive: true, lastLoginAt: true, lockedUntil: true, mustChangePassword: true,
      branchRoles: { where: { role: { not: "PARENT" } }, include: { branch: { select: { id: true, branchName: true, branchCode: true } } }, orderBy: { createdAt: "asc" } },
      instructor: { select: { id: true, employeeCode: true, branchId: true, isActive: true } },
    },
  });
}

/** True when the actor may manage this staff member (shares a branch as admin, and the target is not a Super Admin). */
function canManage(actor: CurrentUser, target: { id: string; branchRoles: { branchId: string; role: AppRole }[] }) {
  if (actor.isSuperAdmin) return true;
  if (target.branchRoles.some((r) => r.role === "SUPER_ADMIN" || r.role === "BRANCH_ADMIN")) return false;
  const mine = new Set(branchScope(actor, ["BRANCH_ADMIN"]) as string[]);
  return target.branchRoles.some((r) => mine.has(r.branchId));
}

async function loadManageable(actor: CurrentUser, userId: string) {
  assertId(userId);
  const target = await prisma.user.findUnique({ where: { id: userId }, include: { branchRoles: { include: { branch: true } } } });
  if (!target || !target.branchRoles.some((r) => r.branch.organizationId === actor.organizationId)) throw new NotFoundError("Staff member not found");
  if (target.id === actor.id) throw new ConflictError("Use “Change password” to manage your own account.");
  if (!canManage(actor, target)) throw new AuthorizationError("You cannot manage this account");
  return target;
}

// ───────────────────────── Commands ─────────────────────────

const createSchema = z.object({
  fullName: reqText(150, "Name"),
  email: z.email("Enter a valid email").max(255).transform((s) => s.toLowerCase().trim()),
  phone: optText(20).transform((v) => (v ? normalizePhone(v) : undefined)),
  role: z.enum(["SUPER_ADMIN", "BRANCH_ADMIN", "ACCOUNTANT", "INSTRUCTOR"], "Choose a role"),
  branchId: z.uuid("Choose a branch"),
});

async function ensureInstructorRow(tx: Tx, userId: string, branchId: string) {
  const existing = await tx.instructor.findUnique({ where: { userId } });
  if (existing) {
    if (!existing.isActive || existing.branchId !== branchId) {
      // An instructor belongs to one home branch; keep the first, just reactivate it.
      await tx.instructor.update({ where: { id: existing.id }, data: { isActive: true } });
    }
    return existing;
  }
  const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { branchCode: true } });
  // Codes may also have been entered by hand (e.g. seed data), so skip any already taken.
  let code = "";
  for (let i = 0; i < 100; i++) {
    code = `${branch.branchCode}-INS-${pad(await nextSequence(tx, `INS-${branch.branchCode}`), 3)}`;
    if (!(await tx.instructor.findFirst({ where: { branchId, employeeCode: code }, select: { id: true } }))) break;
  }
  return tx.instructor.create({ data: { userId, branchId, employeeCode: code, joiningDate: new Date() } });
}

/** Creates a staff login with a temporary password the person must change at first sign-in. */
export async function createStaff(actor: CurrentUser, input: unknown) {
  const data = parseOrThrow(createSchema, input);
  assertGrantable(actor, data.role);
  await assertBranchAccess(actor, data.branchId, ["BRANCH_ADMIN"]);
  const existing = await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } });
  if (existing) throw new ConflictError("Someone already uses this email. Open their account and add a role instead.", { kind: "email-exists", userId: existing.id });

  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  const user = await transaction(async (tx) => {
    const u = await tx.user.create({
      data: { fullName: data.fullName, email: data.email, phone: data.phone, passwordHash, mustChangePassword: true, branchRoles: { create: { branchId: data.branchId, role: data.role } } },
    });
    if (data.role === "INSTRUCTOR") await ensureInstructorRow(tx, u.id, data.branchId);
    await writeAudit(tx, {
      userId: actor.id, branchId: data.branchId, entityType: "user", entityId: u.id, action: "CREATE",
      newValues: { fullName: data.fullName, email: data.email, role: data.role },
    });
    return u;
  });
  return { user, password };
}

const roleSchema = z.object({
  role: z.enum(["SUPER_ADMIN", "BRANCH_ADMIN", "ACCOUNTANT", "INSTRUCTOR"], "Choose a role"),
  branchId: z.uuid("Choose a branch"),
});

export async function addRole(actor: CurrentUser, userId: string, input: unknown) {
  const data = parseOrThrow(roleSchema, input);
  assertGrantable(actor, data.role);
  await assertBranchAccess(actor, data.branchId, ["BRANCH_ADMIN"]);
  assertId(userId);
  const target = await prisma.user.findUnique({ where: { id: userId }, include: { branchRoles: { include: { branch: true } } } });
  if (!target || !target.branchRoles.some((r) => r.branch.organizationId === actor.organizationId)) throw new NotFoundError();
  if (!actor.isSuperAdmin && target.branchRoles.some((r) => r.role === "SUPER_ADMIN" || r.role === "BRANCH_ADMIN")) throw new AuthorizationError();
  if (target.branchRoles.some((r) => r.branchId === data.branchId && r.role === data.role)) throw new ConflictError("They already have this role at this branch");
  await transaction(async (tx) => {
    await tx.userBranchRole.create({ data: { userId, branchId: data.branchId, role: data.role } });
    if (data.role === "INSTRUCTOR") await ensureInstructorRow(tx, userId, data.branchId);
    await writeAudit(tx, { userId: actor.id, branchId: data.branchId, entityType: "user", entityId: userId, action: "ADD_ROLE", newValues: data });
  });
}

export async function removeRole(actor: CurrentUser, userId: string, roleId: string) {
  assertId(roleId);
  const target = await loadManageable(actor, userId);
  const role = target.branchRoles.find((r) => r.id === roleId);
  if (!role) throw new NotFoundError();
  assertGrantable(actor, role.role);
  await assertBranchAccess(actor, role.branchId, ["BRANCH_ADMIN"]);
  if (target.branchRoles.filter((r) => r.role !== "PARENT").length === 1)
    throw new ConflictError("This is their only role. Deactivate the account instead.");
  await transaction(async (tx) => {
    await tx.userBranchRole.delete({ where: { id: roleId } });
    if (role.role === "INSTRUCTOR" && !target.branchRoles.some((r) => r.id !== roleId && r.role === "INSTRUCTOR")) {
      await tx.instructor.updateMany({ where: { userId }, data: { isActive: false } });
    }
    await writeAudit(tx, { userId: actor.id, branchId: role.branchId, entityType: "user", entityId: userId, action: "REMOVE_ROLE", oldValues: { role: role.role, branchId: role.branchId } });
  });
}

export async function setActive(actor: CurrentUser, userId: string, active: boolean, reason?: string) {
  const target = await loadManageable(actor, userId);
  if (target.isActive === active) return;
  await transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data: { isActive: active, ...(active ? { failedLoginCount: 0, lockedUntil: null } : {}) } });
    await writeAudit(tx, { userId: actor.id, entityType: "user", entityId: userId, action: active ? "ACTIVATE" : "DEACTIVATE", reason });
  });
}

/** Issues a new temporary password (and unlocks the account). */
export async function resetPassword(actor: CurrentUser, userId: string) {
  const target = await loadManageable(actor, userId);
  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);
  await transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { passwordHash, mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
    await writeAudit(tx, { userId: actor.id, entityType: "user", entityId: target.id, action: "RESET_PASSWORD" });
  });
  return password;
}

const profileSchema = z.object({ fullName: reqText(150, "Name"), phone: optText(20).transform((v) => (v ? normalizePhone(v) : null)) });

export async function updateStaffProfile(actor: CurrentUser, userId: string, input: unknown) {
  const target = await loadManageable(actor, userId);
  const data = parseOrThrow(profileSchema, input);
  await transaction(async (tx) => {
    await tx.user.update({ where: { id: userId }, data });
    await writeAudit(tx, { userId: actor.id, entityType: "user", entityId: userId, action: "UPDATE", oldValues: { fullName: target.fullName, phone: target.phone }, newValues: data });
  });
}
