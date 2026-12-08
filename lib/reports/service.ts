import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { parseIstDateTime } from "@/lib/dates";
import { toPaise, type Paise } from "@/lib/money";
import { branchScope, type CurrentUser } from "@/lib/permissions";

export const REPORT_ROLES = ["BRANCH_ADMIN", "ACCOUNTANT"] as const;

/** Branch IDs the report covers: the filter if allowed, else every branch in scope. */
async function reportBranches(user: CurrentUser, branchId?: string) {
  const scope = branchScope(user, [...REPORT_ROLES]);
  const all = await prisma.branch.findMany({
    where: { organizationId: user.organizationId, ...(scope === "ALL" ? {} : { id: { in: scope } }) },
    select: { id: true, branchName: true, branchCode: true },
    orderBy: { branchName: "asc" },
  });
  return branchId ? all.filter((b) => b.id === branchId) : all;
}

const n = (v: Prisma.Decimal | number | bigint | null | undefined) => (v === null || v === undefined ? 0 : typeof v === "bigint" ? Number(v) : toPaise(v as Prisma.Decimal));

/**
 * Finance summary for [from, to] (IST dates, inclusive).
 * Revenue = payments received − refunds issued in the range; only approved expenses count.
 */
export async function financeReport(user: CurrentUser, f: { from: string; to: string; branchId?: string }) {
  const branches = await reportBranches(user, f.branchId);
  const ids = branches.map((b) => b.id);
  if (!ids.length) return null;
  const start = parseIstDateTime(`${f.from}T00:00`);
  const end = parseIstDateTime(`${f.to}T23:59`);
  const endExclusive = new Date(end.getTime() + 60_000);

  const [payments, refunds, expenses, byCategory, byMethod, outstanding, admissions, months] = await Promise.all([
    prisma.$queryRaw<{ branch_id: string; total: Prisma.Decimal; count: bigint }[]>`
      SELECT branch_id, SUM(amount) AS total, COUNT(*) AS count FROM payments
       WHERE status IN ('SUCCESS','REFUNDED') AND branch_id = ANY(${ids}::uuid[]) AND payment_date >= ${start} AND payment_date < ${endExclusive}
       GROUP BY branch_id`,
    prisma.$queryRaw<{ branch_id: string; total: Prisma.Decimal }[]>`
      SELECT p.branch_id, SUM(r.amount) AS total FROM payment_refunds r JOIN payments p ON p.id = r.payment_id
       WHERE p.branch_id = ANY(${ids}::uuid[]) AND r.refunded_at >= ${start} AND r.refunded_at < ${endExclusive}
       GROUP BY p.branch_id`,
    prisma.$queryRaw<{ branch_id: string; total: Prisma.Decimal }[]>`
      SELECT branch_id, SUM(amount) AS total FROM expenses
       WHERE approval_status = 'APPROVED' AND branch_id = ANY(${ids}::uuid[]) AND expense_date BETWEEN ${f.from}::date AND ${f.to}::date
       GROUP BY branch_id`,
    prisma.$queryRaw<{ category: string; total: Prisma.Decimal; count: bigint }[]>`
      SELECT c.category_name AS category, SUM(e.amount) AS total, COUNT(*) AS count FROM expenses e JOIN expense_categories c ON c.id = e.category_id
       WHERE e.approval_status = 'APPROVED' AND e.branch_id = ANY(${ids}::uuid[]) AND e.expense_date BETWEEN ${f.from}::date AND ${f.to}::date
       GROUP BY c.category_name ORDER BY total DESC`,
    prisma.$queryRaw<{ method: string; total: Prisma.Decimal; count: bigint }[]>`
      SELECT payment_method AS method, SUM(amount) AS total, COUNT(*) AS count FROM payments
       WHERE status IN ('SUCCESS','REFUNDED') AND branch_id = ANY(${ids}::uuid[]) AND payment_date >= ${start} AND payment_date < ${endExclusive}
       GROUP BY payment_method ORDER BY total DESC`,
    prisma.$queryRaw<{ branch_id: string; outstanding: Prisma.Decimal; overdue: Prisma.Decimal }[]>`
      SELECT f.branch_id, SUM(f.outstanding) AS outstanding, SUM(f.overdue) AS overdue FROM enrolment_finance f JOIN enrolments e ON e.id = f.enrolment_id
       WHERE e.status <> 'CANCELLED' AND f.branch_id = ANY(${ids}::uuid[]) GROUP BY f.branch_id`,
    prisma.$queryRaw<{ enquiries: bigint; converted: bigint; enrolments: bigint }[]>`
      SELECT
        (SELECT COUNT(*) FROM leads WHERE branch_id = ANY(${ids}::uuid[]) AND created_at >= ${start} AND created_at < ${endExclusive}) AS enquiries,
        (SELECT COUNT(*) FROM leads l JOIN students st ON st.id = l.converted_student_id WHERE l.branch_id = ANY(${ids}::uuid[]) AND st.created_at >= ${start} AND st.created_at < ${endExclusive}) AS converted,
        (SELECT COUNT(*) FROM enrolments WHERE branch_id = ANY(${ids}::uuid[]) AND created_at >= ${start} AND created_at < ${endExclusive}) AS enrolments`,
    // Six-month trend ending with the report's last month.
    prisma.$queryRaw<{ month: string; revenue: Prisma.Decimal; refunds: Prisma.Decimal; expenses: Prisma.Decimal }[]>`
      WITH m AS (
        SELECT generate_series(date_trunc('month', ${f.to}::date) - interval '5 months', date_trunc('month', ${f.to}::date), interval '1 month')::date AS month
      )
      SELECT to_char(m.month, 'YYYY-MM') AS month,
        COALESCE((SELECT SUM(amount) FROM payments WHERE status IN ('SUCCESS','REFUNDED') AND branch_id = ANY(${ids}::uuid[])
                  AND date_trunc('month', payment_date AT TIME ZONE 'Asia/Kolkata') = m.month), 0) AS revenue,
        COALESCE((SELECT SUM(r.amount) FROM payment_refunds r JOIN payments p ON p.id = r.payment_id WHERE p.branch_id = ANY(${ids}::uuid[])
                  AND date_trunc('month', r.refunded_at AT TIME ZONE 'Asia/Kolkata') = m.month), 0) AS refunds,
        COALESCE((SELECT SUM(amount) FROM expenses WHERE approval_status = 'APPROVED' AND branch_id = ANY(${ids}::uuid[])
                  AND date_trunc('month', expense_date) = m.month), 0) AS expenses
      FROM m ORDER BY m.month`,
  ]);

  const get = <T extends { branch_id: string }>(rows: T[], id: string) => rows.find((r) => r.branch_id === id);
  const perBranch = branches.map((b) => {
    const received = n(get(payments, b.id)?.total);
    const refunded = n(get(refunds, b.id)?.total);
    const spent = n(get(expenses, b.id)?.total);
    return {
      ...b,
      received,
      refunded,
      revenue: received - refunded,
      expenses: spent,
      net: received - refunded - spent,
      payments: n(get(payments, b.id)?.count),
      outstanding: n(get(outstanding, b.id)?.outstanding),
      overdue: n(get(outstanding, b.id)?.overdue),
    };
  });
  const sum = (k: "received" | "refunded" | "revenue" | "expenses" | "net" | "outstanding" | "overdue" | "payments") => perBranch.reduce((s, b) => s + b[k], 0);
  const fmtMonth = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

  return {
    branches: perBranch,
    totals: {
      received: sum("received"), refunded: sum("refunded"), revenue: sum("revenue"), expenses: sum("expenses"), net: sum("net"),
      outstanding: sum("outstanding"), overdue: sum("overdue"), payments: sum("payments"),
    },
    byCategory: byCategory.map((c) => ({ category: c.category, total: n(c.total), count: Number(c.count) })),
    byMethod: byMethod.map((m) => ({ method: m.method, total: n(m.total), count: Number(m.count) })),
    admissions: { enquiries: Number(admissions[0]?.enquiries ?? 0), converted: Number(admissions[0]?.converted ?? 0), enrolments: Number(admissions[0]?.enrolments ?? 0) },
    trend: months.map((m) => ({
      month: fmtMonth.format(new Date(`${m.month}-01T00:00:00Z`)),
      revenue: (n(m.revenue) - n(m.refunds)) / 100,
      expenses: n(m.expenses) / 100,
    })),
  };
}

export type FinanceReport = NonNullable<Awaited<ReturnType<typeof financeReport>>>;
export type { Paise };
