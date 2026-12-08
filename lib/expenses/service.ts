import "server-only";
import type { ApprovalStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { parseDateOnly, todayIst } from "@/lib/dates";
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, assertId, parseOrThrow } from "@/lib/errors";
import { paiseToInput, parseRupees, toDecimal, toPaise } from "@/lib/money";
import { notify, usersWithRole } from "@/lib/notifications/service";
import { assertBranchAccess, branchScope, type CurrentUser } from "@/lib/permissions";
import { nextSequence, pad } from "@/lib/sequences";
import { optText, reqText } from "@/lib/validation/common";

export const EXPENSE_STAFF = ["BRANCH_ADMIN", "ACCOUNTANT"] as const;
export const PAGE_SIZE = 25;

const isApprover = (user: CurrentUser, branchId: string) =>
  user.isSuperAdmin || user.roles.some((r) => r.branchId === branchId && r.role === "BRANCH_ADMIN");
export { isApprover as canApproveExpense };

export async function expenseCategories(user: CurrentUser, includeInactive = false) {
  return prisma.expenseCategory.findMany({
    where: { organizationId: user.organizationId, ...(includeInactive ? {} : { isActive: true }) },
    orderBy: { categoryName: "asc" },
  });
}

export async function listExpenses(user: CurrentUser, f: { branchId?: string; status?: ApprovalStatus; categoryId?: string; from?: string; to?: string; page?: number }) {
  const scope = branchScope(user, [...EXPENSE_STAFF]);
  const and: Prisma.ExpenseWhereInput[] = [scope === "ALL" ? { branch: { organizationId: user.organizationId } } : { branchId: { in: scope } }];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.status) and.push({ approvalStatus: f.status });
  if (f.categoryId) and.push({ categoryId: f.categoryId });
  if (f.from) and.push({ expenseDate: { gte: parseDateOnly(f.from) } });
  if (f.to) and.push({ expenseDate: { lte: parseDateOnly(f.to) } });
  const where = { AND: and };
  const page = f.page ?? 1;
  const [total, expenses, approved, pending] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        branch: { select: { branchCode: true } },
        category: { select: { categoryName: true } },
        creator: { select: { fullName: true } },
        approver: { select: { fullName: true } },
      },
    }),
    prisma.expense.aggregate({ where: { AND: [...and, { approvalStatus: "APPROVED" }] }, _sum: { amount: true } }),
    prisma.expense.aggregate({ where: { AND: [...and, { approvalStatus: "PENDING" }] }, _sum: { amount: true }, _count: true }),
  ]);
  return { total, page, pageSize: PAGE_SIZE, expenses, approvedTotal: toPaise(approved._sum.amount), pendingTotal: toPaise(pending._sum.amount), pendingCount: pending._count };
}

const expenseSchema = z.object({
  branchId: z.uuid("Choose a branch"),
  categoryId: z.uuid("Choose a category"),
  description: reqText(1000, "Description"),
  amount: z.string().transform(parseRupees).pipe(z.number({ error: "Enter a valid amount" }).positive("Enter an amount above zero")),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date"),
  paymentMethod: optText(30),
  vendorName: optText(150),
});

/** Records an expense. Admins' expenses are approved at once; accountants' wait for a branch admin. */
export async function createExpense(user: CurrentUser, input: unknown) {
  const d = parseOrThrow(expenseSchema, input);
  await assertBranchAccess(user, d.branchId, [...EXPENSE_STAFF]);
  if (d.expenseDate > todayIst()) throw new ValidationError({ expenseDate: ["The date cannot be in the future"] });
  const category = await prisma.expenseCategory.findFirst({ where: { id: d.categoryId, organizationId: user.organizationId, isActive: true } });
  if (!category) throw new ValidationError({ categoryId: ["Choose a category"] });
  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: d.branchId } });
  const auto = isApprover(user, d.branchId);

  return transaction(async (tx) => {
    const year = d.expenseDate.slice(0, 4);
    const n = await nextSequence(tx, `EXP-${branch.branchCode}-${year}`);
    const e = await tx.expense.create({
      data: {
        branchId: d.branchId, categoryId: d.categoryId, description: d.description, amount: toDecimal(d.amount), expenseDate: parseDateOnly(d.expenseDate),
        paymentMethod: d.paymentMethod, vendorName: d.vendorName, expenseNumber: `EXP-${branch.branchCode}-${year}-${pad(n, 5)}`,
        approvalStatus: auto ? "APPROVED" : "PENDING", createdBy: user.id, approvedBy: auto ? user.id : null,
      },
    });
    await writeAudit(tx, { userId: user.id, branchId: d.branchId, entityType: "expense", entityId: e.id, action: "CREATE", newValues: { ...d, amount: paiseToInput(d.amount), status: e.approvalStatus } });
    if (!auto) {
      await notify(tx, {
        userIds: await usersWithRole(tx, d.branchId, ["BRANCH_ADMIN"]),
        branchId: d.branchId,
        title: "Expense waiting for approval",
        message: `${e.expenseNumber}: ${d.description} — ₹${paiseToInput(d.amount)} (${category.categoryName}) by ${user.fullName}`,
        type: "EXPENSE_PENDING",
        link: "/admin/expenses?status=PENDING",
        dedupeKey: `expense-pending:${e.id}`,
      });
    }
    return e;
  });
}

const decisionSchema = z.object({ decision: z.enum(["APPROVED", "REJECTED"]), reason: optText(300) });

/** Approve or reject a pending expense, or void (reject) an approved one with a reason. */
export async function decideExpense(user: CurrentUser, id: string, input: unknown) {
  assertId(id);
  const d = parseOrThrow(decisionSchema, input);
  const e = await prisma.expense.findFirst({ where: { id, branch: { organizationId: user.organizationId } } });
  if (!e) throw new NotFoundError("Expense not found");
  if (!isApprover(user, e.branchId)) throw new AuthorizationError("Only a branch admin can approve expenses");
  if (e.approvalStatus === "REJECTED") throw new ConflictError("This expense was already rejected");
  if (e.approvalStatus === "APPROVED" && d.decision === "APPROVED") throw new ConflictError("Already approved");
  if (d.decision === "REJECTED" && !d.reason) throw new ValidationError({ reason: ["Give a reason"] });
  if (d.decision === "APPROVED" && e.createdBy === user.id && !user.isSuperAdmin) throw new AuthorizationError("Another admin must approve your own expense");

  await transaction(async (tx) => {
    await tx.expense.update({ where: { id }, data: { approvalStatus: d.decision, approvedBy: user.id } });
    await writeAudit(tx, {
      userId: user.id, branchId: e.branchId, entityType: "expense", entityId: id, action: e.approvalStatus === "APPROVED" ? "VOID" : d.decision,
      oldValues: { status: e.approvalStatus }, newValues: { status: d.decision }, reason: d.reason,
    });
    if (e.createdBy && e.createdBy !== user.id) {
      await notify(tx, {
        userIds: [e.createdBy], branchId: e.branchId,
        title: `Expense ${d.decision === "APPROVED" ? "approved" : "rejected"}`,
        message: `${e.expenseNumber} — ${e.description}${d.reason ? ` (${d.reason})` : ""}`,
        type: "EXPENSE_DECISION", link: "/admin/expenses",
      });
    }
  });
}

const categorySchema = z.object({ categoryName: reqText(100, "Category name") });

export async function createCategory(user: CurrentUser, input: unknown) {
  if (!user.isSuperAdmin) throw new AuthorizationError("Only a Super Admin can add categories");
  const d = parseOrThrow(categorySchema, input);
  const exists = await prisma.expenseCategory.findFirst({ where: { organizationId: user.organizationId, categoryName: { equals: d.categoryName, mode: "insensitive" } } });
  if (exists) {
    if (!exists.isActive) await prisma.expenseCategory.update({ where: { id: exists.id }, data: { isActive: true } });
    return exists;
  }
  return prisma.expenseCategory.create({ data: { organizationId: user.organizationId, categoryName: d.categoryName } });
}

export async function toggleCategory(user: CurrentUser, id: string) {
  if (!user.isSuperAdmin) throw new AuthorizationError();
  assertId(id);
  const c = await prisma.expenseCategory.findFirst({ where: { id, organizationId: user.organizationId } });
  if (!c) throw new NotFoundError();
  await prisma.expenseCategory.update({ where: { id }, data: { isActive: !c.isActive } });
}
