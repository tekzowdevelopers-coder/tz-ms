import { InstallmentBadge } from "@/components/shared/badges";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState, StatCard } from "@/components/ui/stat-card";
import { PAYMENT_METHOD_LABELS } from "@/lib/billing/constants";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatInr, toPaise } from "@/lib/money";
import { myFees } from "@/lib/parent/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Fees & receipts · STEMHub" };

export default async function ParentFeesPage() {
  const user = await requirePortal("parent");
  const fees = await myFees(user);
  const all = fees.flatMap((f) => f.enrolments.map((e) => e.schedule.totals));
  const sum = (k: "due" | "paid" | "outstanding" | "overdue") => all.reduce((s, t) => s + t[k], 0);

  return (
    <>
      <PageHeader title="Fees & receipts" description="Instalments, payments and downloadable receipts" />
      {fees.some((f) => !f.hidden) && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <StatCard label="Paid so far" value={formatInr(sum("paid"))} icon="payments" tone="emerald" />
          <StatCard label="Balance" value={formatInr(sum("outstanding"))} icon="receipts" tone="cyan" />
          <StatCard label="Overdue" value={formatInr(sum("overdue"))} icon="timetable" tone={sum("overdue") > 0 ? "rose" : "emerald"} alert={sum("overdue") > 0} />
        </div>
      )}
      {fees.length === 0 && <div className="card"><EmptyState icon="receipts" title="Nothing to show yet" /></div>}
      <div className="space-y-6">
        {fees.map((f) => (
          <section key={f.student.id} className="card">
            <h2 className="card-title px-5 pt-5">{f.student.fullName}</h2>
            {f.hidden ? (
              <p className="p-5 text-sm text-slate-500">Fee details for {f.student.fullName} are shared with another guardian. Contact {f.student.branch.branchName}{f.student.branch.phone ? ` (${f.student.branch.phone})` : ""} if you need them.</p>
            ) : f.enrolments.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">No fees yet.</p>
            ) : (
              f.enrolments.map((e) => (
                <div key={e.id} className="border-t border-slate-100 first:border-t-0">
                  <p className="px-5 pt-4 text-sm font-medium text-navy">{e.package.course.courseName} — {e.package.packageName} <span className="font-normal text-slate-500">· total {formatInr(toPaise(e.finalFee))}</span></p>
                  <div className="mt-2 overflow-x-auto">
                    <table className="table">
                      <thead><tr><th>#</th><th>Due date</th><th className="text-right">Amount</th><th className="text-right">Paid</th><th className="text-right">Balance</th><th>Status</th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {e.schedule.rows.map((r) => (
                          <tr key={r.id}>
                            <td>{r.number}</td>
                            <td>{formatDate(r.dueDate)}</td>
                            <td className="text-right tabular-nums">{formatInr(r.due)}</td>
                            <td className="text-right tabular-nums">{formatInr(r.paid)}</td>
                            <td className={`text-right tabular-nums ${r.overdue ? "font-medium text-rose-600" : ""}`}>{formatInr(r.outstanding)}</td>
                            <td><InstallmentBadge status={r.status} overdue={r.overdue} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {e.payments.length > 0 && (
                    <ul className="space-y-2 px-5 py-4">
                      {e.payments.map((p) => {
                        const refunded = p.refunds.reduce((s, r) => s + toPaise(r.amount), 0);
                        return (
                          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                            <span>
                              <strong className="tabular-nums text-navy">{formatInr(toPaise(p.amount))}</strong> · {PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod} · {formatDateTime(p.paymentDate)}
                              {refunded > 0 && <span className="text-rose-600"> · {formatInr(refunded)} refunded</span>}
                            </span>
                            {p.receipt && (
                              <a href={`/api/receipts/${p.receipt.id}/pdf?download=1`} className="link">Download receipt {p.receipt.receiptNumber}</a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))
            )}
          </section>
        ))}
      </div>
    </>
  );
}
