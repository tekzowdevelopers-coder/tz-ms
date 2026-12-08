import "server-only";
import { Prisma, type EnrolmentStatus } from "@prisma/client";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { parseDateOnly, parseIstDateTime, todayIst } from "@/lib/dates";
import { AuthorizationError, ConflictError, NotFoundError, ValidationError, assertId, parseOrThrow } from "@/lib/errors";
import { findPrice } from "@/lib/courses/service";
import { paiseToInput, parseRupees, splitEqual, toDecimal, toPaise, type Paise } from "@/lib/money";
import { assertBranchAccess, branchScope, type CurrentUser } from "@/lib/permissions";
import { nextSequence, pad } from "@/lib/sequences";
import { optText, reqText } from "@/lib/validation/common";
import { dueDateFor, expectedEndFor, installmentStatus } from "./schedule";
import { notify, parentUsersOf } from "@/lib/notifications/service";
import { ENROLMENT_MANAGERS, FINANCE_STAFF, PAYMENT_METHODS } from "./constants";

type Tx = Prisma.TransactionClient;
export const PAGE_SIZE = 20;

const COUNTED: Prisma.PaymentWhereInput = { status: { in: ["SUCCESS", "REFUNDED"] } };

// ───────────────────────── Shared computations ─────────────────────────

type InstallmentWithAllocs = Prisma.InstallmentGetPayload<{ include: { allocations: { include: { payment: { select: { status: true } } } } } }>;

/** Paid/outstanding per instalment, with overdue derived from today's IST date. */
export function summarizeInstallments(installments: InstallmentWithAllocs[], today = todayIst()) {
  const rows = installments
    .slice()
    .sort((a, b) => a.installmentNumber - b.installmentNumber)
    .map((i) => {
      const due = toPaise(i.amountDue);
      const waived = toPaise(i.waivedAmount);
      const paid = i.allocations
        .filter((a) => a.payment.status === "SUCCESS" || a.payment.status === "REFUNDED")
        .reduce((s, a) => s + toPaise(a.allocatedAmount), 0);
      const outstanding = Math.max(due - paid - waived, 0);
      const dueDate = i.dueDate.toISOString().slice(0, 10);
      return {
        id: i.id,
        number: i.installmentNumber,
        dueDate: i.dueDate,
        due,
        paid,
        waived,
        waiverReason: i.waiverReason,
        outstanding,
        overdue: outstanding > 0 && dueDate < today,
        status: installmentStatus(due, paid, waived),
      };
    });
  const total = (k: "due" | "paid" | "waived" | "outstanding") => rows.reduce((s, r) => s + r[k], 0);
  return {
    rows,
    totals: {
      due: total("due"),
      paid: total("paid"),
      waived: total("waived"),
      outstanding: total("outstanding"),
      overdue: rows.filter((r) => r.overdue).reduce((s, r) => s + r.outstanding, 0),
    },
  };
}

async function refreshStatuses(tx: Tx, enrolmentId: string) {
  const insts = await tx.installment.findMany({
    where: { enrolmentId },
    include: { allocations: { include: { payment: { select: { status: true } } } } },
  });
  for (const r of summarizeInstallments(insts).rows) {
    const current = insts.find((i) => i.id === r.id)!;
    if (current.status !== r.status) await tx.installment.update({ where: { id: r.id }, data: { status: r.status } });
  }
}

function scopeWhere(user: CurrentUser, roles = FINANCE_STAFF): Prisma.EnrolmentWhereInput {
  const scope = branchScope(user, roles);
  return scope === "ALL" ? { branch: { organizationId: user.organizationId } } : { branchId: { in: scope } };
}

export function canManageEnrolment(user: CurrentUser, branchId: string) {
  return user.isSuperAdmin || user.roles.some((r) => r.branchId === branchId && ENROLMENT_MANAGERS.includes(r.role));
}
export function canTakePayment(user: CurrentUser, branchId: string) {
  return user.isSuperAdmin || user.roles.some((r) => r.branchId === branchId && FINANCE_STAFF.includes(r.role));
}

// ───────────────────────── Queries ─────────────────────────

export async function listEnrolments(
  user: CurrentUser,
  f: { q?: string; branchId?: string; status?: EnrolmentStatus; dues?: boolean; page?: number },
) {
  const and: Prisma.EnrolmentWhereInput[] = [scopeWhere(user)];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.status) and.push({ status: f.status });
  if (f.q) {
    const q = f.q.trim();
    and.push({
      OR: [
        { enrolmentNumber: { contains: q, mode: "insensitive" } },
        { student: { fullName: { contains: q, mode: "insensitive" } } },
        { student: { studentCode: { contains: q, mode: "insensitive" } } },
      ],
    });
  }
  if (f.dues) {
    const ids = await prisma.$queryRaw<{ enrolment_id: string }[]>`SELECT enrolment_id FROM enrolment_finance WHERE outstanding > 0`;
    and.push({ id: { in: ids.map((r) => r.enrolment_id) }, status: { not: "CANCELLED" } });
  }
  const where = { AND: and };
  const page = f.page ?? 1;
  const [total, enrolments] = await Promise.all([
    prisma.enrolment.count({ where }),
    prisma.enrolment.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        student: { select: { id: true, fullName: true, studentCode: true } },
        branch: { select: { branchName: true, branchCode: true } },
        package: { select: { packageName: true, totalSessions: true, course: { select: { courseName: true } } } },
      },
    }),
  ]);
  const finance = await financeFor(enrolments.map((e) => e.id));
  return { total, page, pageSize: PAGE_SIZE, enrolments: enrolments.map((e) => ({ ...e, finance: finance.get(e.id) })) };
}

/** Paid / outstanding / overdue in paise, from the enrolment_finance view. */
export async function financeFor(ids: string[]) {
  const map = new Map<string, { paid: Paise; waived: Paise; outstanding: Paise; overdue: Paise }>();
  if (!ids.length) return map;
  const rows = await prisma.$queryRaw<{ enrolment_id: string; paid: Prisma.Decimal; waived: Prisma.Decimal; outstanding: Prisma.Decimal; overdue: Prisma.Decimal }[]>`
    SELECT enrolment_id, paid, waived, outstanding, overdue FROM enrolment_finance WHERE enrolment_id = ANY(${ids}::uuid[])`;
  for (const r of rows)
    map.set(r.enrolment_id, { paid: toPaise(r.paid), waived: toPaise(r.waived), outstanding: toPaise(r.outstanding), overdue: toPaise(r.overdue) });
  return map;
}

export async function getEnrolment(user: CurrentUser, id: string) {
  assertId(id);
  const enrolment = await prisma.enrolment.findFirst({
    where: { AND: [{ id }, scopeWhere(user)] },
    include: {
      student: { select: { id: true, fullName: true, studentCode: true, parents: { where: { isPrimary: true }, include: { parent: true } } } },
      branch: true,
      gradeGroup: true,
      creator: { select: { fullName: true } },
      package: { include: { course: true } },
      installments: { include: { allocations: { include: { payment: { select: { status: true } } } } } },
      payments: {
        orderBy: { paymentDate: "desc" },
        include: {
          receipt: true,
          receiver: { select: { fullName: true } },
          refunds: { orderBy: { refundedAt: "asc" }, include: { user: { select: { fullName: true } } } },
          allocations: { include: { installment: { select: { installmentNumber: true } } } },
        },
      },
    },
  });
  if (!enrolment) throw new NotFoundError("Enrolment not found");
  const progress = await prisma.$queryRaw<{ completed_sessions: number; remaining_sessions: number; progress_percentage: Prisma.Decimal; learning_hours: Prisma.Decimal }[]>`
    SELECT completed_sessions::int, remaining_sessions::int, progress_percentage, learning_hours FROM enrolment_progress WHERE enrolment_id = ${id}::uuid`;
  return { ...enrolment, schedule: summarizeInstallments(enrolment.installments), progress: progress[0] ?? null };
}

/** Upcoming and overdue instalments for the fees desk. */
export async function dueInstallments(user: CurrentUser, f: { branchId?: string; view: "overdue" | "upcoming"; days?: number }) {
  const today = parseDateOnly(todayIst());
  const until = new Date(today.getTime() + (f.days ?? 30) * 86_400_000);
  const insts = await prisma.installment.findMany({
    where: {
      status: { in: ["PENDING", "PARTIAL"] },
      dueDate: f.view === "overdue" ? { lt: today } : { gte: today, lte: until },
      enrolment: { AND: [scopeWhere(user), { status: { not: "CANCELLED" } }, ...(f.branchId ? [{ branchId: f.branchId }] : [])] },
    },
    orderBy: { dueDate: "asc" },
    take: 200,
    include: {
      allocations: { include: { payment: { select: { status: true } } } },
      enrolment: {
        select: {
          id: true, enrolmentNumber: true, branchId: true,
          branch: { select: { branchCode: true } },
          student: { select: { id: true, fullName: true, studentCode: true, parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true } } } } } },
          package: { select: { packageName: true } },
        },
      },
    },
  });
  return insts
    .map((i) => ({ ...summarizeInstallments([i]).rows[0], enrolment: i.enrolment }))
    .filter((r) => r.outstanding > 0);
}

export async function listPayments(user: CurrentUser, f: { branchId?: string; q?: string; from?: string; to?: string; page?: number }) {
  const scope = branchScope(user, FINANCE_STAFF);
  const and: Prisma.PaymentWhereInput[] = [scope === "ALL" ? { branch: { organizationId: user.organizationId } } : { branchId: { in: scope } }];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.from) and.push({ paymentDate: { gte: parseIstDateTime(`${f.from}T00:00`) } });
  if (f.to) and.push({ paymentDate: { lte: parseIstDateTime(`${f.to}T23:59`) } });
  if (f.q) {
    const q = f.q.trim();
    and.push({
      OR: [
        { paymentNumber: { contains: q, mode: "insensitive" } },
        { receipt: { receiptNumber: { contains: q, mode: "insensitive" } } },
        { transactionReference: { contains: q, mode: "insensitive" } },
        { enrolment: { student: { fullName: { contains: q, mode: "insensitive" } } } },
      ],
    });
  }
  const where = { AND: and };
  const page = f.page ?? 1;
  const [total, payments, sum] = await Promise.all([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: { paymentDate: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        receipt: true,
        branch: { select: { branchCode: true } },
        refunds: { select: { amount: true } },
        enrolment: { select: { id: true, enrolmentNumber: true, student: { select: { fullName: true, studentCode: true } } } },
      },
    }),
    prisma.payment.aggregate({ where: { AND: [...and, COUNTED] }, _sum: { amount: true } }),
  ]);
  return { total, page, pageSize: PAGE_SIZE, payments, collected: toPaise(sum._sum.amount) };
}

// ───────────────────────── Enrolment ─────────────────────────

const enrolmentSchema = z.object({
  studentId: z.uuid("Choose a student"),
  packageId: z.uuid("Choose a package"),
  gradeGroupId: z.uuid("Choose a grade group"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date"),
  discountAmount: z.preprocess((v) => (v === "" || v === undefined ? "0" : v), z.string().transform(parseRupees).pipe(z.number({ error: "Enter a valid discount" }).min(0))),
  discountReason: optText(300),
  installmentMode: z.enum(["EQUAL", "CUSTOM"]).default("EQUAL"),
  notes: optText(2000),
});

export async function createEnrolment(user: CurrentUser, input: Record<string, string>) {
  const data = parseOrThrow(enrolmentSchema, input);
  const student = await prisma.student.findFirst({
    where: { id: data.studentId, branch: { organizationId: user.organizationId } },
    include: { branch: true },
  });
  if (!student) throw new NotFoundError("Student not found");
  await assertBranchAccess(user, student.branchId, ENROLMENT_MANAGERS);
  if (student.status === "ARCHIVED") throw new ConflictError("This student is archived. Reactivate the profile before enrolling.");

  const pkg = await prisma.coursePackage.findFirst({
    where: { id: data.packageId, isActive: true, course: { organizationId: user.organizationId, isActive: true } },
    include: { installmentRules: { orderBy: { installmentNumber: "asc" } }, course: true },
  });
  if (!pkg) throw new ValidationError({ packageId: ["This package is not available"] });

  const start = parseDateOnly(data.startDate);
  const price = await findPrice(prisma, student.branchId, pkg.id, data.gradeGroupId, start);
  if (!price) throw new ConflictError(`No fee is set for this package and grade group at ${student.branch.branchName} on that date. Ask a Super Admin to add the price.`);

  const courseFee = toPaise(price.feeAmount);
  if (data.discountAmount > courseFee) throw new ValidationError({ discountAmount: ["Discount cannot be more than the course fee"] });
  if (data.discountAmount > 0 && !data.discountReason) throw new ValidationError({ discountReason: ["Give a reason for the discount"] });
  const finalFee = courseFee - data.discountAmount;

  const dueMonths = pkg.installmentRules.length ? pkg.installmentRules.map((r) => r.dueMonth) : [1];
  let amounts: Paise[] = [];
  if (finalFee > 0) {
    if (data.installmentMode === "EQUAL") {
      amounts = splitEqual(finalFee, dueMonths.length);
      if (amounts.some((a) => a <= 0)) throw new ConflictError("The fee is too small to split into instalments. Use custom amounts.");
    } else {
      const errors: Record<string, string[]> = {};
      amounts = dueMonths.map((_, i) => {
        const v = parseRupees(input[`amount_${i + 1}`] ?? "");
        if (!(v > 0)) errors[`amount_${i + 1}`] = ["Enter an amount above zero"];
        return v;
      });
      if (Object.keys(errors).length) throw new ValidationError(errors);
      const sum = amounts.reduce((s, a) => s + a, 0);
      if (sum !== finalFee)
        throw new ValidationError({ installmentMode: [`Custom amounts add up to ${paiseToInput(sum)}, but the final fee is ${paiseToInput(finalFee)}`] });
    }
  }

  const duplicate = await prisma.enrolment.findFirst({
    where: { studentId: student.id, packageId: pkg.id, status: { in: ["ACTIVE", "ON_HOLD"] } },
    select: { enrolmentNumber: true },
  });
  if (duplicate) throw new ConflictError(`${student.fullName} already has an active enrolment in this package (${duplicate.enrolmentNumber}).`);

  return transaction(async (tx) => {
    const year = data.startDate.slice(0, 4);
    const seq = await nextSequence(tx, `ENR-${student.branch.branchCode}-${year}`);
    const enrolment = await tx.enrolment.create({
      data: {
        studentId: student.id,
        branchId: student.branchId,
        packageId: pkg.id,
        gradeGroupId: data.gradeGroupId,
        enrolmentNumber: `ENR-${student.branch.branchCode}-${year}-${pad(seq, 4)}`,
        startDate: start,
        expectedEndDate: expectedEndFor(start, pkg.durationMonths),
        courseFee: toDecimal(courseFee),
        discountAmount: toDecimal(data.discountAmount),
        discountReason: data.discountReason,
        finalFee: toDecimal(finalFee),
        installmentMode: data.installmentMode,
        notes: data.notes,
        createdBy: user.id,
        installments: {
          create: amounts.map((a, i) => ({ installmentNumber: i + 1, dueDate: dueDateFor(start, dueMonths[i]), amountDue: toDecimal(a) })),
        },
      },
    });
    if (student.status === "INACTIVE") await tx.student.update({ where: { id: student.id }, data: { status: "ACTIVE" } });
    await writeAudit(tx, {
      userId: user.id, branchId: student.branchId, entityType: "enrolment", entityId: enrolment.id, action: "CREATE",
      newValues: {
        enrolmentNumber: enrolment.enrolmentNumber, package: `${pkg.course.courseName} — ${pkg.packageName}`, startDate: data.startDate,
        courseFee: paiseToInput(courseFee), discount: paiseToInput(data.discountAmount), finalFee: paiseToInput(finalFee),
        installments: amounts.map(paiseToInput), mode: data.installmentMode,
      },
      reason: data.discountReason,
    });
    return enrolment;
  });
}

const statusChangeSchema = z.object({
  status: z.enum(["ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"]),
  reason: reqText(300, "Reason"),
});

export async function changeEnrolmentStatus(user: CurrentUser, id: string, input: unknown) {
  assertId(id);
  const data = parseOrThrow(statusChangeSchema, input);
  const enrolment = await prisma.enrolment.findFirst({ where: { id, branch: { organizationId: user.organizationId } } });
  if (!enrolment) throw new NotFoundError();
  await assertBranchAccess(user, enrolment.branchId, ENROLMENT_MANAGERS);
  if (enrolment.status === data.status) return;
  await transaction(async (tx) => {
    await tx.enrolment.update({ where: { id }, data: { status: data.status } });
    if (data.status === "CANCELLED" || data.status === "COMPLETED") {
      await tx.batchStudent.updateMany({ where: { enrolmentId: id, leftAt: null }, data: { leftAt: parseDateOnly(todayIst()) } });
    }
    await writeAudit(tx, {
      userId: user.id, branchId: enrolment.branchId, entityType: "enrolment", entityId: id, action: "STATUS_CHANGE",
      oldValues: { status: enrolment.status }, newValues: { status: data.status }, reason: data.reason,
    });
  });
}

const dueDateSchema = z.object({
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  reason: reqText(300, "Reason"),
});

export async function rescheduleInstallment(user: CurrentUser, installmentId: string, input: unknown) {
  assertId(installmentId);
  const data = parseOrThrow(dueDateSchema, input);
  const inst = await prisma.installment.findFirst({ where: { id: installmentId, enrolment: { branch: { organizationId: user.organizationId } } }, include: { enrolment: true } });
  if (!inst) throw new NotFoundError();
  await assertBranchAccess(user, inst.enrolment.branchId, ENROLMENT_MANAGERS);
  await transaction(async (tx) => {
    await tx.installment.update({ where: { id: installmentId }, data: { dueDate: parseDateOnly(data.dueDate) } });
    await writeAudit(tx, {
      userId: user.id, branchId: inst.enrolment.branchId, entityType: "installment", entityId: installmentId, action: "RESCHEDULE",
      oldValues: { dueDate: inst.dueDate.toISOString().slice(0, 10) }, newValues: { dueDate: data.dueDate }, reason: data.reason,
    });
  });
  return inst.enrolmentId;
}

// ───────────────────────── Payments ─────────────────────────

const paymentSchema = z.object({
  amount: z.string().transform(parseRupees).pipe(z.number({ error: "Enter a valid amount" }).positive("Enter an amount above zero")),
  paymentMethod: z.enum(PAYMENT_METHODS.map((m) => m.id) as [string, ...string[]], { error: "Choose a payment method" }),
  transactionReference: optText(150),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the payment date"),
  allocation: z.enum(["AUTO", "MANUAL"]).default("AUTO"),
  notes: optText(1000),
});

/**
 * Records a payment against an enrolment, allocates it to instalments (oldest first or as chosen)
 * and issues a receipt — all in one transaction. Over-payments are rejected.
 */
export async function recordPayment(user: CurrentUser, enrolmentId: string, input: Record<string, string>) {
  assertId(enrolmentId);
  const data = parseOrThrow(paymentSchema, input);
  if (data.paymentMethod !== "CASH" && !data.transactionReference)
    throw new ValidationError({ transactionReference: ["Enter the UPI / card / cheque / bank reference"] });
  if (data.paymentDate > todayIst()) throw new ValidationError({ paymentDate: ["Payment date cannot be in the future"] });

  const enrolmentRow = await prisma.enrolment.findFirst({ where: { id: enrolmentId, branch: { organizationId: user.organizationId } }, include: { branch: true } });
  if (!enrolmentRow) throw new NotFoundError("Enrolment not found");
  await assertBranchAccess(user, enrolmentRow.branchId, FINANCE_STAFF);
  if (enrolmentRow.status === "CANCELLED") throw new ConflictError("This enrolment is cancelled; payments cannot be recorded.");

  return transaction(async (tx) => {
    // Serialise payments for this enrolment so two cashiers cannot over-collect.
    await tx.$queryRaw`SELECT id FROM enrolments WHERE id = ${enrolmentId}::uuid FOR UPDATE`;
    const insts = await tx.installment.findMany({
      where: { enrolmentId },
      include: { allocations: { include: { payment: { select: { status: true } } } } },
    });
    const { rows, totals } = summarizeInstallments(insts);
    if (totals.outstanding === 0) throw new ConflictError("Nothing is due on this enrolment.");
    if (data.amount > totals.outstanding)
      throw new ValidationError({ amount: [`Amount is more than the balance due (${paiseToInput(totals.outstanding)})`] });

    const plan: { installmentId: string; amount: Paise }[] = [];
    if (data.allocation === "AUTO") {
      let left = data.amount;
      for (const r of rows) {
        if (left === 0) break;
        const take = Math.min(left, r.outstanding);
        if (take > 0) plan.push({ installmentId: r.id, amount: take });
        left -= take;
      }
    } else {
      const errors: Record<string, string[]> = {};
      for (const r of rows) {
        const raw = input[`alloc_${r.id}`];
        if (!raw) continue;
        const v = parseRupees(raw);
        if (!(v >= 0)) errors[`alloc_${r.id}`] = ["Enter a valid amount"];
        else if (v > r.outstanding) errors[`alloc_${r.id}`] = [`Only ${paiseToInput(r.outstanding)} is due`];
        else if (v > 0) plan.push({ installmentId: r.id, amount: v });
      }
      if (Object.keys(errors).length) throw new ValidationError(errors);
      const sum = plan.reduce((s, p) => s + p.amount, 0);
      if (sum !== data.amount)
        throw new ValidationError({ allocation: [`Allocated ${paiseToInput(sum)} of ${paiseToInput(data.amount)}. Allocate the full amount.`] });
    }

    const code = enrolmentRow.branch.branchCode;
    const year = data.paymentDate.slice(0, 4);
    const [paySeq, rcpSeq] = [await nextSequence(tx, `PAY-${code}-${year}`), await nextSequence(tx, `RCP-${code}-${year}`)];
    const paymentDate = data.paymentDate === todayIst() ? new Date() : parseIstDateTime(`${data.paymentDate}T12:00`);
    const payment = await tx.payment.create({
      data: {
        enrolmentId,
        branchId: enrolmentRow.branchId,
        paymentNumber: `PAY-${code}-${year}-${pad(paySeq, 5)}`,
        amount: toDecimal(data.amount),
        paymentMethod: data.paymentMethod,
        transactionReference: data.transactionReference,
        paymentDate,
        status: "SUCCESS",
        receivedBy: user.id,
        notes: data.notes,
        allocations: { create: plan.map((p) => ({ installmentId: p.installmentId, allocatedAmount: toDecimal(p.amount) })) },
        receipt: { create: { receiptNumber: `RCP-${code}-${year}-${pad(rcpSeq, 5)}` } },
      },
      include: { receipt: true },
    });
    await refreshStatuses(tx, enrolmentId);
    await writeAudit(tx, {
      userId: user.id, branchId: enrolmentRow.branchId, entityType: "payment", entityId: payment.id, action: "CREATE",
      newValues: {
        paymentNumber: payment.paymentNumber, receiptNumber: payment.receipt?.receiptNumber, amount: paiseToInput(data.amount),
        method: data.paymentMethod, reference: data.transactionReference ?? null, allocations: plan.map((p) => ({ ...p, amount: paiseToInput(p.amount) })),
      },
    });
    const student = await tx.student.findUniqueOrThrow({ where: { id: enrolmentRow.studentId }, select: { fullName: true } });
    await notify(tx, {
      userIds: await parentUsersOf(tx, enrolmentRow.studentId, true),
      branchId: enrolmentRow.branchId,
      title: "Payment received — thank you!",
      message: `₹${paiseToInput(data.amount)} received for ${student.fullName}. Receipt ${payment.receipt?.receiptNumber ?? ""}.`,
      type: "PAYMENT_RECEIVED",
      link: "/parent/fees",
      dedupeKey: `payment:${payment.id}`,
    });
    return payment;
  });
}

const refundSchema = z.object({
  amount: z.string().transform(parseRupees).pipe(z.number({ error: "Enter a valid amount" }).positive("Enter an amount above zero")),
  reason: reqText(300, "Reason"),
  method: optText(30),
});

/** Refunds part or all of a payment. Allocations are released from the latest instalment first. */
export async function refundPayment(user: CurrentUser, paymentId: string, input: unknown) {
  assertId(paymentId);
  const data = parseOrThrow(refundSchema, input);
  const payment = await prisma.payment.findFirst({ where: { id: paymentId, branch: { organizationId: user.organizationId } } });
  if (!payment) throw new NotFoundError("Payment not found");
  await assertBranchAccess(user, payment.branchId, ENROLMENT_MANAGERS);

  return transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
    const fresh = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      include: { refunds: true, allocations: { include: { installment: { select: { installmentNumber: true } } } } },
    });
    if (fresh.status !== "SUCCESS") throw new ConflictError("Only successful payments can be refunded");
    const refunded = fresh.refunds.reduce((s, r) => s + toPaise(r.amount), 0);
    const available = toPaise(fresh.amount) - refunded;
    if (data.amount > available) throw new ValidationError({ amount: [`At most ${paiseToInput(available)} can be refunded`] });

    let release = data.amount;
    const allocs = fresh.allocations.slice().sort((a, b) => b.installment.installmentNumber - a.installment.installmentNumber);
    for (const a of allocs) {
      if (release === 0) break;
      const current = toPaise(a.allocatedAmount);
      const take = Math.min(release, current);
      if (take === current) await tx.paymentAllocation.delete({ where: { id: a.id } });
      else await tx.paymentAllocation.update({ where: { id: a.id }, data: { allocatedAmount: toDecimal(current - take) } });
      release -= take;
    }
    const refund = await tx.paymentRefund.create({
      data: { paymentId, amount: toDecimal(data.amount), reason: data.reason, method: data.method, refundedBy: user.id },
    });
    if (data.amount === available) await tx.payment.update({ where: { id: paymentId }, data: { status: "REFUNDED" } });
    await refreshStatuses(tx, fresh.enrolmentId);
    await writeAudit(tx, {
      userId: user.id, branchId: fresh.branchId, entityType: "payment", entityId: paymentId, action: "REFUND",
      newValues: { refundId: refund.id, amount: paiseToInput(data.amount), method: data.method ?? null, fullyRefunded: data.amount === available },
      reason: data.reason,
    });
    return fresh.enrolmentId;
  });
}

const waiverSchema = z.object({
  amount: z.string().transform(parseRupees).pipe(z.number({ error: "Enter a valid amount" }).positive("Enter an amount above zero")),
  reason: reqText(300, "Reason"),
});

/** Writes off part of an unpaid instalment, with a reason. */
export async function waiveInstallment(user: CurrentUser, installmentId: string, input: unknown) {
  assertId(installmentId);
  const data = parseOrThrow(waiverSchema, input);
  const inst = await prisma.installment.findFirst({
    where: { id: installmentId, enrolment: { branch: { organizationId: user.organizationId } } },
    include: { enrolment: true },
  });
  if (!inst) throw new NotFoundError();
  await assertBranchAccess(user, inst.enrolment.branchId, ENROLMENT_MANAGERS);

  return transaction(async (tx) => {
    const fresh = await tx.installment.findUniqueOrThrow({
      where: { id: installmentId },
      include: { allocations: { include: { payment: { select: { status: true } } } } },
    });
    const row = summarizeInstallments([fresh]).rows[0];
    if (data.amount > row.outstanding) throw new ValidationError({ amount: [`Only ${paiseToInput(row.outstanding)} is unpaid`] });
    const waived = row.waived + data.amount;
    await tx.installment.update({
      where: { id: installmentId },
      data: {
        waivedAmount: toDecimal(waived),
        waiverReason: fresh.waiverReason ? `${fresh.waiverReason}; ${data.reason}`.slice(0, 300) : data.reason,
      },
    });
    await refreshStatuses(tx, inst.enrolmentId);
    await writeAudit(tx, {
      userId: user.id, branchId: inst.enrolment.branchId, entityType: "installment", entityId: installmentId, action: "WAIVE",
      oldValues: { waived: paiseToInput(row.waived) }, newValues: { waived: paiseToInput(waived) }, reason: data.reason,
    });
    return inst.enrolmentId;
  });
}

// ───────────────────────── Receipts ─────────────────────────

/** Loads a receipt for staff with finance access, or a parent allowed to see this child's fees. */
export async function getReceipt(user: CurrentUser, receiptId: string) {
  assertId(receiptId);
  const receipt = await prisma.receipt.findFirst({
    where: { id: receiptId, payment: { branch: { organizationId: user.organizationId } } },
    include: {
      payment: {
        include: {
          receiver: { select: { fullName: true } },
          refunds: true,
          branch: { include: { organization: true } },
          allocations: { include: { installment: { select: { installmentNumber: true, dueDate: true } } } },
          enrolment: {
            include: {
              student: { select: { id: true, fullName: true, studentCode: true, parents: { include: { parent: { select: { userId: true, parentName: true } } } } } },
              package: { include: { course: true } },
            },
          },
        },
      },
    },
  });
  if (!receipt) throw new NotFoundError("Receipt not found");
  const p = receipt.payment;
  const staff = canTakePayment(user, p.branchId);
  const parent = p.enrolment.student.parents.some((l) => l.canViewFinance && l.parent.userId === user.id);
  if (!staff && !parent) throw new AuthorizationError();
  return receipt;
}
