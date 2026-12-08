import "server-only";
import type { AppRole, Prisma } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { NotFoundError, assertId } from "@/lib/errors";
import type { CurrentUser } from "@/lib/permissions";

type Db = Prisma.TransactionClient | typeof prisma;

export type NewNotification = {
  userIds: string[];
  branchId?: string | null;
  title: string;
  message: string;
  type: string;
  link?: string;
  /** Same key → created once per user, so scheduled jobs can run any number of times. */
  dedupeKey?: string;
};

/** Creates in-app notifications; duplicates (same dedupe key and user) are silently skipped. */
export async function notify(db: Db, n: NewNotification) {
  const userIds = [...new Set(n.userIds)];
  if (!userIds.length) return 0;
  const res = await db.notification.createMany({
    data: userIds.map((userId) => ({
      userId,
      branchId: n.branchId ?? null,
      title: n.title.slice(0, 200),
      message: n.message,
      notificationType: n.type,
      link: n.link,
      dedupeKey: n.dedupeKey ? `${n.dedupeKey}:${userId}`.slice(0, 200) : null,
    })),
    skipDuplicates: true,
  });
  return res.count;
}

/** Active users holding any of the roles at the branch (Super Admins are not spammed with branch chores). */
export async function usersWithRole(db: Db, branchId: string, roles: AppRole[]) {
  const rows = await db.userBranchRole.findMany({ where: { branchId, role: { in: roles }, user: { isActive: true } }, select: { userId: true } });
  return rows.map((r) => r.userId);
}

/** Parent logins allowed to see a student's fees (or any parent login, when finance is not involved). */
export async function parentUsersOf(db: Db, studentId: string, financeOnly: boolean) {
  const links = await db.parentStudent.findMany({
    where: { studentId, ...(financeOnly ? { canViewFinance: true } : {}), parent: { userId: { not: null }, user: { isActive: true } } },
    select: { parent: { select: { userId: true } } },
  });
  return links.map((l) => l.parent.userId!).filter(Boolean);
}

export async function listNotifications(user: CurrentUser, f: { unreadOnly?: boolean; take?: number } = {}) {
  return prisma.notification.findMany({
    where: { userId: user.id, ...(f.unreadOnly ? { isRead: false } : {}) },
    orderBy: { createdAt: "desc" },
    take: f.take ?? 100,
  });
}

export async function markRead(user: CurrentUser, id: string) {
  assertId(id);
  const res = await prisma.notification.updateMany({ where: { id, userId: user.id }, data: { isRead: true } });
  if (!res.count) throw new NotFoundError();
}

export async function markAllRead(user: CurrentUser) {
  await prisma.notification.updateMany({ where: { userId: user.id, isRead: false }, data: { isRead: true } });
}
