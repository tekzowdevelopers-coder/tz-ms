import "server-only";
import { Prisma } from "@prisma/client";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { AuthorizationError, assertBranchAccess, type CurrentUser } from "@/lib/permissions";
import { branchSchema } from "@/lib/validation/branch";

export type FieldErrors = Partial<Record<string, string[]>>;
export type ServiceResult<T> = { ok: true; data: T } | { ok: false; error: string; fieldErrors?: FieldErrors };

export async function listBranches(user: CurrentUser) {
  return prisma.branch.findMany({
    where: user.isSuperAdmin
      ? { organizationId: user.organizationId }
      : { id: { in: user.roles.map((r) => r.branchId) } },
    orderBy: [{ isActive: "desc" }, { branchName: "asc" }],
    include: { _count: { select: { students: true, batches: true } } },
  });
}

export async function createBranch(user: CurrentUser, input: unknown): Promise<ServiceResult<{ id: string }>> {
  if (!user.isSuperAdmin) throw new AuthorizationError("Only a Super Admin can create branches");
  const parsed = branchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please fix the highlighted fields", fieldErrors: parsed.error.flatten().fieldErrors };

  try {
    const branch = await transaction(async (tx) => {
      const created = await tx.branch.create({ data: { ...parsed.data, organizationId: user.organizationId } });
      await writeAudit(tx, {
        userId: user.id,
        branchId: created.id,
        entityType: "branch",
        entityId: created.id,
        action: "CREATE",
        newValues: parsed.data,
      });
      return created;
    });
    return { ok: true, data: { id: branch.id } };
  } catch (e) {
    return uniqueCodeError(e);
  }
}

export async function updateBranch(user: CurrentUser, branchId: string, input: unknown): Promise<ServiceResult<{ id: string }>> {
  await assertBranchAccess(user, branchId, ["BRANCH_ADMIN"]);
  const existing = await prisma.branch.findUniqueOrThrow({ where: { id: branchId } });

  const parsed = branchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Please fix the highlighted fields", fieldErrors: parsed.error.flatten().fieldErrors };

  // Branch admins may edit contact details only; code and active status are organization-level.
  const data = user.isSuperAdmin
    ? parsed.data
    : { branchName: parsed.data.branchName, address: parsed.data.address, phone: parsed.data.phone, email: parsed.data.email };

  try {
    await transaction(async (tx) => {
      await tx.branch.update({ where: { id: branchId }, data });
      await writeAudit(tx, {
        userId: user.id,
        branchId,
        entityType: "branch",
        entityId: branchId,
        action: "UPDATE",
        oldValues: {
          branchCode: existing.branchCode,
          branchName: existing.branchName,
          address: existing.address,
          phone: existing.phone,
          email: existing.email,
          isActive: existing.isActive,
        },
        newValues: data,
      });
    });
    return { ok: true, data: { id: branchId } };
  } catch (e) {
    return uniqueCodeError(e);
  }
}

function uniqueCodeError(e: unknown): ServiceResult<never> {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return { ok: false, error: "That branch code is already in use", fieldErrors: { branchCode: ["Already in use"] } };
  }
  throw e;
}
