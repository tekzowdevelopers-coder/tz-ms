import { NextResponse } from "next/server";
import { prisma } from "@/lib/database/prisma";
import { parseDateOnly, parseIstDateTime } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { PAYMENT_METHOD_LABELS } from "@/lib/billing/constants";
import { toPaise } from "@/lib/money";
import { branchScope, canAccessAny, getCurrentUser } from "@/lib/permissions";
import { workbook, xlsxResponse } from "@/lib/reports/excel";
import { REPORT_ROLES, financeReport } from "@/lib/reports/service";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const rs = (v: unknown) => toPaise(v as never) / 100;

/** Finance workbook: summary by branch, payments, refunds and approved expenses for the date range. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessAny(user, [...REPORT_ROLES])) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const s = new URL(req.url).searchParams;
  const from = s.get("from") ?? "";
  const to = s.get("to") ?? "";
  if (!ISO.test(from) || !ISO.test(to) || from > to) return NextResponse.json({ error: "Invalid date range" }, { status: 400 });
  try {
    const report = await financeReport(user, { from, to, branchId: s.get("branchId") ?? undefined });
    if (!report) throw new AppError("No branches", 404);
    const ids = report.branches.map((b) => b.id);
    const scope = branchScope(user, [...REPORT_ROLES]);
    if (scope !== "ALL" && ids.some((id) => !scope.includes(id))) throw new AppError("Forbidden", 403);
    const start = parseIstDateTime(`${from}T00:00`);
    const end = parseIstDateTime(`${to}T23:59`);
    const [payments, refunds, expenses] = await Promise.all([
      prisma.payment.findMany({
        where: { branchId: { in: ids }, status: { in: ["SUCCESS", "REFUNDED"] }, paymentDate: { gte: start, lte: end } },
        orderBy: { paymentDate: "asc" },
        include: { branch: true, receipt: true, receiver: { select: { fullName: true } }, enrolment: { include: { student: true, package: true } } },
      }),
      prisma.paymentRefund.findMany({
        where: { payment: { branchId: { in: ids } }, refundedAt: { gte: start, lte: end } },
        orderBy: { refundedAt: "asc" },
        include: { payment: { include: { branch: true, enrolment: { include: { student: true } } } }, user: { select: { fullName: true } } },
      }),
      prisma.expense.findMany({
        where: { branchId: { in: ids }, approvalStatus: "APPROVED", expenseDate: { gte: parseDateOnly(from), lte: parseDateOnly(to) } },
        orderBy: { expenseDate: "asc" },
        include: { branch: true, category: true, creator: { select: { fullName: true } } },
      }),
    ]);
    const buf = await workbook([
      {
        name: "Summary",
        title: `Finance summary ${from} to ${to}`,
        columns: [
          { header: "Branch", key: "branch", width: 26 }, { header: "Received", key: "received", money: true, width: 16 },
          { header: "Refunds", key: "refunded", money: true, width: 14 }, { header: "Revenue", key: "revenue", money: true, width: 16 },
          { header: "Expenses", key: "expenses", money: true, width: 16 }, { header: "Net", key: "net", money: true, width: 16 },
          { header: "Outstanding (today)", key: "outstanding", money: true, width: 20 }, { header: "Overdue (today)", key: "overdue", money: true, width: 18 },
        ],
        rows: [
          ...report.branches.map((b) => ({ branch: b.branchName, received: b.received / 100, refunded: b.refunded / 100, revenue: b.revenue / 100, expenses: b.expenses / 100, net: b.net / 100, outstanding: b.outstanding / 100, overdue: b.overdue / 100 })),
          { branch: "TOTAL", received: report.totals.received / 100, refunded: report.totals.refunded / 100, revenue: report.totals.revenue / 100, expenses: report.totals.expenses / 100, net: report.totals.net / 100, outstanding: report.totals.outstanding / 100, overdue: report.totals.overdue / 100 },
        ],
      },
      {
        name: "Payments",
        columns: [
          { header: "Date", key: "date", date: true }, { header: "Branch", key: "branch" }, { header: "Receipt", key: "receipt", width: 22 },
          { header: "Payment no.", key: "number", width: 22 }, { header: "Student", key: "student", width: 24 }, { header: "Code", key: "code", width: 16 },
          { header: "Package", key: "package", width: 22 }, { header: "Method", key: "method" }, { header: "Reference", key: "ref", width: 20 },
          { header: "Amount", key: "amount", money: true, width: 14 }, { header: "Status", key: "status" }, { header: "Received by", key: "by", width: 20 },
        ],
        rows: payments.map((p) => ({
          date: p.paymentDate, branch: p.branch.branchCode, receipt: p.receipt?.receiptNumber, number: p.paymentNumber, student: p.enrolment.student.fullName,
          code: p.enrolment.student.studentCode, package: p.enrolment.package.packageName, method: PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod,
          ref: p.transactionReference, amount: rs(p.amount), status: p.status, by: p.receiver?.fullName,
        })),
      },
      {
        name: "Refunds",
        columns: [
          { header: "Date", key: "date", date: true }, { header: "Branch", key: "branch" }, { header: "Payment no.", key: "number", width: 22 },
          { header: "Student", key: "student", width: 24 }, { header: "Amount", key: "amount", money: true, width: 14 }, { header: "Method", key: "method" },
          { header: "Reason", key: "reason", width: 40 }, { header: "By", key: "by", width: 20 },
        ],
        rows: refunds.map((r) => ({ date: r.refundedAt, branch: r.payment.branch.branchCode, number: r.payment.paymentNumber, student: r.payment.enrolment.student.fullName, amount: rs(r.amount), method: r.method, reason: r.reason, by: r.user?.fullName })),
      },
      {
        name: "Expenses",
        columns: [
          { header: "Date", key: "date", date: true }, { header: "Branch", key: "branch" }, { header: "Expense no.", key: "number", width: 22 },
          { header: "Category", key: "category", width: 20 }, { header: "Description", key: "description", width: 40 }, { header: "Vendor", key: "vendor", width: 20 },
          { header: "Paid by", key: "method" }, { header: "Amount", key: "amount", money: true, width: 14 }, { header: "Recorded by", key: "by", width: 20 },
        ],
        rows: expenses.map((e) => ({ date: e.expenseDate, branch: e.branch.branchCode, number: e.expenseNumber, category: e.category.categoryName, description: e.description, vendor: e.vendorName, method: e.paymentMethod, amount: rs(e.amount), by: e.creator?.fullName })),
      },
    ]);
    return xlsxResponse(buf, `stemhub-finance-${from}-to-${to}.xlsx`);
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
