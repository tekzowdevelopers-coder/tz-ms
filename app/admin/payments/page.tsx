import Link from "next/link";
import { PaymentStatusBadge } from "@/components/shared/badges";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { EmptyState, StatCard } from "@/components/ui/stat-card";
import { FINANCE_STAFF, PAYMENT_METHOD_LABELS } from "@/lib/billing/constants";
import { dueInstallments, listPayments } from "@/lib/billing/service";
import { formatDate, formatDateTime, todayIst } from "@/lib/dates";
import { formatInr, toPaise } from "@/lib/money";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { billingMessages } from "@/lib/whatsapp";

export const metadata = { title: "Fees & payments · STEMHub" };

const TABS = [
  { id: "overdue", label: "Overdue" },
  { id: "upcoming", label: "Due in 30 days" },
  { id: "payments", label: "Payments received" },
] as const;

export default async function PaymentsPage({ searchParams }: PageProps<"/admin/payments">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, FINANCE_STAFF)) return <NoAccess title="Fees & payments" message="You don't have access to fees." />;
  const sp = await searchParams;
  const tab = TABS.find((t) => t.id === firstParam(sp.tab))?.id ?? "overdue";
  const branches = await branchOptions(user, FINANCE_STAFF);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const q = firstParam(sp.q)?.trim() || undefined;
  const today = todayIst();
  const monthStart = `${today.slice(0, 8)}01`;
  const from = firstParam(sp.from) || undefined;
  const to = firstParam(sp.to) || undefined;

  const [overdue, upcoming, month, list] = await Promise.all([
    dueInstallments(user, { branchId, view: "overdue" }),
    dueInstallments(user, { branchId, view: "upcoming", days: 30 }),
    listPayments(user, { branchId, from: monthStart, to: today, page: 1 }),
    tab === "payments" ? listPayments(user, { branchId, q, from, to, page: pageFromParam(sp.page) }) : null,
  ]);
  const sum = (rows: { outstanding: number }[]) => rows.reduce((s, r) => s + r.outstanding, 0);
  const rows = tab === "overdue" ? overdue : upcoming;
  const qs = (t: string) => `/admin/payments?tab=${t}${branchId ? `&branch=${branchId}` : ""}`;

  return (
    <>
      <PageHeader eyebrow="Finance" title="Fees & payments" description="Collections, upcoming dues and overdue balances" />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Collected this month" value={formatInr(month.collected)} hint={`${month.total} payment${month.total === 1 ? "" : "s"} since ${formatDate(new Date(`${monthStart}T00:00:00Z`))}`} icon="payments" tone="emerald" href={qs("payments")} />
        <StatCard label="Overdue" value={formatInr(sum(overdue))} hint={`${overdue.length} instalment${overdue.length === 1 ? "" : "s"} past due`} icon="receipts" tone="rose" alert={overdue.length > 0} href={qs("overdue")} />
        <StatCard label="Due in the next 30 days" value={formatInr(sum(upcoming))} hint={`${upcoming.length} instalment${upcoming.length === 1 ? "" : "s"}`} icon="timetable" tone="cyan" href={qs("upcoming")} />
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 pt-3">
          <nav className="flex gap-1" aria-label="Views">
            {TABS.map((t) => (
              <Link key={t.id} href={qs(t.id)} className={tab === t.id ? "tab tab-active" : "tab"} aria-current={tab === t.id ? "page" : undefined}>
                {t.label}
              </Link>
            ))}
          </nav>
          {branches.length > 1 && (
            <form action="/admin/payments" className="flex gap-2 pb-3">
              <input type="hidden" name="tab" value={tab} />
              <select name="branch" defaultValue={branchId ?? ""} className="input py-1.5!" aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
              <button className="btn-secondary py-1.5!">Apply</button>
            </form>
          )}
        </div>

        {tab !== "payments" && (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Enrolment</th>
                  <th>Instalment</th>
                  <th>Due date</th>
                  <th className="text-right">Balance</th>
                  <th>Parent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const parent = r.enrolment.student.parents[0]?.parent;
                  const amount = formatInr(r.outstanding);
                  const msg = parent
                    ? r.overdue
                      ? billingMessages.paymentOverdue(parent.parentName, r.enrolment.student.fullName, amount, r.enrolment.branch.branchCode)
                      : billingMessages.paymentReminder(parent.parentName, r.enrolment.student.fullName, amount, formatDate(r.dueDate), r.enrolment.branch.branchCode)
                    : "";
                  const days = Math.round((new Date(`${today}T00:00:00Z`).getTime() - r.dueDate.getTime()) / 86_400_000);
                  return (
                    <tr key={r.id}>
                      <td>
                        <Link href={`/admin/students/${r.enrolment.student.id}`} className="font-medium text-navy hover:underline">{r.enrolment.student.fullName}</Link>
                        <div className="text-xs text-slate-500">{r.enrolment.student.studentCode}</div>
                      </td>
                      <td>
                        <Link href={`/admin/enrolments/${r.enrolment.id}`} className="link font-mono text-xs">{r.enrolment.enrolmentNumber}</Link>
                        <div className="text-xs text-slate-500">{r.enrolment.package.packageName}</div>
                      </td>
                      <td>#{r.number}</td>
                      <td>
                        {formatDate(r.dueDate)}
                        <div className={`text-xs ${r.overdue ? "text-rose-600" : "text-slate-500"}`}>
                          {r.overdue ? `${days} day${days === 1 ? "" : "s"} overdue` : days === 0 ? "Today" : `in ${-days} day${days === -1 ? "" : "s"}`}
                        </div>
                      </td>
                      <td className={`text-right font-medium tabular-nums ${r.overdue ? "text-rose-600" : "text-navy"}`}>{amount}</td>
                      <td>
                        {parent ? (
                          <>
                            {parent.parentName}
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              {parent.phone} <WhatsAppButton compact phone={parent.phone} message={msg} label="Remind" />
                            </div>
                          </>
                        ) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length === 0 && (
              <EmptyState icon="payments" title={tab === "overdue" ? "Nothing overdue" : "Nothing due in the next 30 days"}>
                {tab === "overdue" ? "Every instalment past its due date has been paid or waived." : "Upcoming instalments will appear here."}
              </EmptyState>
            )}
          </div>
        )}

        {tab === "payments" && list && (
          <>
            <form className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4" action="/admin/payments">
              <input type="hidden" name="tab" value="payments" />
              {branchId && <input type="hidden" name="branch" value={branchId} />}
              <input name="q" defaultValue={q} placeholder="Receipt, payment no., reference or student" className="input max-w-sm" aria-label="Search" />
              <label className="text-xs text-slate-500">From<input type="date" name="from" defaultValue={from} className="input" /></label>
              <label className="text-xs text-slate-500">To<input type="date" name="to" defaultValue={to} className="input" /></label>
              <button className="btn-secondary">Filter</button>
              <span className="ml-auto text-sm text-slate-500">Total received: <strong className="text-navy tabular-nums">{formatInr(list.collected)}</strong></span>
            </form>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Receipt</th>
                    <th>Student</th>
                    <th>Method</th>
                    <th className="text-right">Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {list.payments.map((p) => {
                    const refunded = p.refunds.reduce((s, r) => s + toPaise(r.amount), 0);
                    return (
                      <tr key={p.id}>
                        <td className="whitespace-nowrap">{formatDateTime(p.paymentDate)}</td>
                        <td>
                          {p.receipt ? <a href={`/api/receipts/${p.receipt.id}/pdf`} target="_blank" rel="noopener" className="link font-mono text-xs">{p.receipt.receiptNumber}</a> : "—"}
                          <div className="font-mono text-[11px] text-slate-400">{p.paymentNumber}</div>
                        </td>
                        <td>
                          <Link href={`/admin/enrolments/${p.enrolment.id}`} className="font-medium text-navy hover:underline">{p.enrolment.student.fullName}</Link>
                          <div className="text-xs text-slate-500">{p.enrolment.enrolmentNumber}</div>
                        </td>
                        <td>{PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod}<div className="text-xs text-slate-500">{p.transactionReference}</div></td>
                        <td className="text-right tabular-nums">
                          {formatInr(toPaise(p.amount))}
                          {refunded > 0 && <div className="text-xs text-rose-600">−{formatInr(refunded)}</div>}
                        </td>
                        <td><PaymentStatusBadge status={p.status} refunded={refunded > 0} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {list.payments.length === 0 && <EmptyState icon="receipts" title="No payments found" />}
            </div>
            <Pagination basePath="/admin/payments" params={{ tab: "payments", branch: branchId, q, from, to }} page={list.page} pageSize={list.pageSize} total={list.total} />
          </>
        )}
      </div>
    </>
  );
}
