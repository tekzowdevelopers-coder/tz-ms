import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";

type Db = Prisma.TransactionClient | typeof prisma;

/** Records an auditable change. Never pass passwords, tokens or other secrets. */
export async function writeAudit(
  db: Db,
  entry: {
    userId: string;
    branchId?: string | null;
    entityType: string;
    entityId: string;
    action: string;
    oldValues?: Prisma.InputJsonValue;
    newValues?: Prisma.InputJsonValue;
    reason?: string;
  },
) {
  await db.auditLog.create({ data: entry });
}

export const AUDIT_VIEWERS = ["BRANCH_ADMIN"] as const;
export const AUDIT_PAGE_SIZE = 50;

/** Where an audited record can be opened in the admin portal. */
export function auditEntityHref(entityType: string, entityId: string) {
  const map: Record<string, string> = {
    student: `/admin/students/${entityId}`, lead: `/admin/enquiries/${entityId}`, enrolment: `/admin/enrolments/${entityId}`,
    batch: `/admin/batches/${entityId}`, class_session: `/admin/sessions/${entityId}`, course: `/admin/courses/${entityId}`, instructor_remark: "/admin/staff",
  };
  return map[entityType];
}

/**
 * Audit trail, newest first. Super Admins see everything in the organisation (including sign-ins);
 * branch admins see entries for their branches. Read-only: entries are never edited or deleted.
 */
export async function listAudit(
  user: { isSuperAdmin: boolean; organizationId: string; roles: { branchId: string; role: string }[] },
  f: { branchId?: string; entityType?: string; action?: string; q?: string; from?: Date; to?: Date; page?: number },
) {
  const adminBranches = user.roles.filter((r) => r.role === "BRANCH_ADMIN").map((r) => r.branchId);
  const and: Prisma.AuditLogWhereInput[] = [];
  if (user.isSuperAdmin) {
    and.push({ OR: [{ branch: { organizationId: user.organizationId } }, { branchId: null, user: { branchRoles: { some: { branch: { organizationId: user.organizationId } } } } }] });
  } else {
    and.push({ branchId: { in: adminBranches } });
  }
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.entityType) and.push({ entityType: f.entityType });
  if (f.action) and.push({ action: f.action });
  if (f.from) and.push({ createdAt: { gte: f.from } });
  if (f.to) and.push({ createdAt: { lt: f.to } });
  if (f.q) and.push({ OR: [{ user: { fullName: { contains: f.q, mode: "insensitive" } } }, { reason: { contains: f.q, mode: "insensitive" } }] });
  const where = { AND: and };
  const page = Math.max(1, f.page ?? 1);
  const [total, entries, facets] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where, orderBy: { createdAt: "desc" }, skip: (page - 1) * AUDIT_PAGE_SIZE, take: AUDIT_PAGE_SIZE,
      include: { user: { select: { fullName: true } }, branch: { select: { branchCode: true } } },
    }),
    prisma.auditLog.groupBy({ by: ["entityType", "action"], where: { AND: and.slice(0, 1) }, _count: true }),
  ]);
  return {
    total, page, pageSize: AUDIT_PAGE_SIZE, entries,
    entityTypes: [...new Set(facets.map((x) => x.entityType))].sort(),
    actions: [...new Set(facets.map((x) => x.action))].sort(),
  };
}
