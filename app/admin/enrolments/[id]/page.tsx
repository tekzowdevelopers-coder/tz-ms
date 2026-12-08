import Link from "next/link";
import { notFound } from "next/navigation";
import { PaymentForm } from "@/components/billing/payment-form";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { EnrolmentStatusBadge, InstallmentBadge, PaymentStatusBadge } from "@/components/shared/badges";
import { UUID_RE, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { ProgressBar, StatCard } from "@/components/ui/stat-card";
import { ENROLMENT_STATUS_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/billing/constants";
import { canManageEnrolment, canTakePayment, getEnrolment } from "@/lib/billing/service";
import { formatDate, formatDateTime, todayIst } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { formatInr, toPaise } from "@/lib/money";
import { requirePortal } from "@/lib/permissions";
import { billingMessages } from "@/lib/whatsapp";
import { recordPaymentAction, refundAction, rescheduleAction, statusAction, waiveAction } from "../actions";

export const metadata = { title: "Enrolment · STEMHub" };

export default async function EnrolmentPage({ params, searchParams }: PageProps<"/admin/enrolments/[id]">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const e = await getEnrolment(user, id).catch((err) => {
    if (err instanceof AppError) notFound();
    throw err;
  });
  const created = firstParam((await searchParams).created) === "1";
  const manage = canManageEnrolment(user, e.branchId);
  const takePayment = canTakePayment(user, e.branchId) && e.status !== "CANCELLED";
  const { rows, totals } = e.schedule;
  const fee = toPaise(e.finalFee);
  const parent = e.student.parents[0]?.parent;
  const nextDue = rows.find((r) => r.outstanding > 0);
  const sessionsDone = e.progress?.completed_sessions ?? 0;

  const reminder =
    parent && nextDue
      ? nextDue.overdue
        ? billingMessages.paymentOverdue(parent.parentName, e.student.fullName, formatInr(totals.overdue), e.branch.branchName)
        : billingMessages.paymentReminder(parent.parentName, e.student.fullName, formatInr(nextDue.outstanding), formatDate(nextDue.dueDate), e.branch.branchName)
      : null;

  return (
    <>
      <PageHeader
        eyebrow={`Enrolment · ${e.branch.branchName}`}
        title={e.student.fullName}
        description={`${e.enrolmentNumber} · ${e.package.course.courseName} — ${e.package.packageName}`}
        actions={
          <div className="flex items-center gap-2">
            <EnrolmentStatusBadge status={e.status} />
            <Link href={`/admin/students/${e.student.id}`} className="btn-secondary">Student profile</Link>
          </div>
        }
      />
      {created && (
        <p role="status" className="mb-6 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Enrolment created with {rows.length} instalment{rows.length === 1 ? "" : "s"}. Record the first payment below, then add the student to a batch.
        </p>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Final fee" value={formatInr(fee)} hint={toPaise(e.discountAmount) > 0 ? `After ${formatInr(toPaise(e.discountAmount))} discount` : "No discount"} icon="enrolments" tone="navy" />
        <StatCard label="Collected" value={formatInr(totals.paid)} hint={fee > 0 ? `${Math.round((totals.paid / fee) * 100)}% of the fee` : "Free enrolment"} icon="payments" tone="emerald" />
        <StatCard label="Balance due" value={formatInr(totals.outstanding)} hint={totals.waived > 0 ? `${formatInr(totals.waived)} waived` : nextDue ? `Next: ${formatDate(nextDue.dueDate)}` : "Fully settled"} icon="receipts" tone="cyan" />
        <StatCard label="Overdue" value={formatInr(totals.overdue)} hint={totals.overdue > 0 ? "Follow up with the parent" : "Nothing overdue"} icon="attendance" tone={totals.overdue > 0 ? "rose" : "emerald"} alert={totals.overdue > 0} />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <section className="card">
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
              <h2 className="card-title">Instalment schedule</h2>
              {reminder && parent && <WhatsAppButton phone={parent.phone} message={reminder} label="Send fee reminder" />}
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Due date</th>
                    <th className="text-right">Amount</th>
                    <th className="text-right">Paid</th>
                    <th className="text-right">Balance</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id} className="align-top">
                      <td className="font-medium text-navy">{r.number}</td>
                      <td>
                        {formatDate(r.dueDate)}
                        {manage && r.outstanding > 0 && (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-xs text-cyan-dark">Manage</summary>
                            <div className="mt-2 grid w-72 gap-4">
                              <ActionForm action={rescheduleAction.bind(null, id, r.id)} className="space-y-2">
                                <Field label="New due date" name="dueDate"><input type="date" name="dueDate" required className="input" /></Field>
                                <Field label="Reason" name="reason"><input name="reason" required className="input" /></Field>
                                <SubmitButton variant="secondary">Change due date</SubmitButton>
                              </ActionForm>
                              <ActionForm action={waiveAction.bind(null, id, r.id)} className="space-y-2">
                                <Field label="Waive amount (₹)" name="amount"><input name="amount" inputMode="decimal" required className="input" placeholder={(r.outstanding / 100).toString()} /></Field>
                                <Field label="Reason" name="reason"><input name="reason" required className="input" placeholder="e.g. scholarship" /></Field>
                                <SubmitButton variant="secondary">Record waiver</SubmitButton>
                              </ActionForm>
                            </div>
                          </details>
                        )}
                      </td>
                      <td className="text-right tabular-nums">{formatInr(r.due)}</td>
                      <td className="text-right tabular-nums">
                        {formatInr(r.paid)}
                        {r.waived > 0 && <div className="text-xs text-violet-600" title={r.waiverReason ?? ""}>{formatInr(r.waived)} waived</div>}
                      </td>
                      <td className={`text-right tabular-nums ${r.overdue ? "font-medium text-rose-600" : ""}`}>{formatInr(r.outstanding)}</td>
                      <td><InstallmentBadge status={r.status} overdue={r.overdue} /></td>
                    </tr>
                  ))}
                  {rows.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-slate-400">No instalments (free enrolment).</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title px-5 pt-5">Payments and receipts</h2>
            <ul className="mt-3 divide-y divide-slate-100">
              {e.payments.map((p) => {
                const refunded = p.refunds.reduce((s, r) => s + toPaise(r.amount), 0);
                const refundable = p.status === "SUCCESS" ? toPaise(p.amount) - refunded : 0;
                return (
                  <li key={p.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="text-lg font-semibold text-navy tabular-nums">{formatInr(toPaise(p.amount))}</span>
                      <PaymentStatusBadge status={p.status} refunded={refunded > 0} />
                      <span className="text-sm text-slate-500">
                        {PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod}
                        {p.transactionReference && ` · ${p.transactionReference}`}
                      </span>
                      <span className="ml-auto flex items-center gap-3 text-sm">
                        {p.receipt && (
                          <a href={`/api/receipts/${p.receipt.id}/pdf`} target="_blank" rel="noopener" className="link">
                            {p.receipt.receiptNumber}
                          </a>
                        )}
                        {p.receipt && parent && (
                          <WhatsAppButton compact phone={parent.phone} label="Share" message={billingMessages.paymentReceived(parent.parentName, e.student.fullName, formatInr(toPaise(p.amount)), p.receipt.receiptNumber)} />
                        )}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDateTime(p.paymentDate)} · {p.paymentNumber} · received by {p.receiver?.fullName ?? "—"} · applied to{" "}
                      {p.allocations.length ? p.allocations.map((a) => `#${a.installment.installmentNumber}`).join(", ") : "—"}
                    </p>
                    {p.refunds.map((r) => (
                      <p key={r.id} className="mt-1 text-xs text-rose-600">
                        Refunded {formatInr(toPaise(r.amount))} on {formatDateTime(r.refundedAt)} by {r.user?.fullName ?? "—"} — {r.reason}
                      </p>
                    ))}
                    {manage && refundable > 0 && (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs font-medium text-rose-600">Refund…</summary>
                        <ActionForm action={refundAction.bind(null, id, p.id)} className="mt-2 grid max-w-xl gap-3 sm:grid-cols-3">
                          <Field label="Amount (₹)" name="amount"><input name="amount" inputMode="decimal" required className="input" placeholder={(refundable / 100).toString()} /></Field>
                          <Field label="Refund via" name="method"><Select name="method" options={["Cash", "UPI", "Bank transfer", "Card reversal", "Cheque"]} /></Field>
                          <Field label="Reason" name="reason"><input name="reason" required className="input" /></Field>
                          <div className="sm:col-span-3"><SubmitButton variant="danger" pendingText="Refunding…">Record refund</SubmitButton></div>
                        </ActionForm>
                      </details>
                    )}
                  </li>
                );
              })}
              {e.payments.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">No payments yet.</li>}
            </ul>
          </section>
        </div>

        <aside className="space-y-6">
          {takePayment && totals.outstanding > 0 && (
            <section className="card overflow-hidden">
              <div className="bg-gradient-to-br from-navy to-navy-light px-5 py-4 text-white">
                <h2 className="font-semibold">Record a payment</h2>
                <p className="text-xs text-slate-300">A receipt is issued automatically</p>
              </div>
              <div className="p-5">
                <PaymentForm
                  action={recordPaymentAction.bind(null, id)}
                  rows={rows.map((r) => ({ id: r.id, number: r.number, dueLabel: formatDate(r.dueDate), outstanding: r.outstanding, overdue: r.overdue }))}
                  balance={totals.outstanding}
                  today={todayIst()}
                />
              </div>
            </section>
          )}

          <section className="card p-5">
            <h2 className="card-title mb-4">Course progress</h2>
            <ProgressBar value={Number(e.progress?.progress_percentage ?? 0)} label="Course progress" />
            <p className="mt-2 text-sm text-slate-600">
              {sessionsDone} of {e.package.totalSessions} sessions attended · {Number(e.progress?.learning_hours ?? 0).toFixed(1)} learning hours
            </p>
          </section>

          <section className="card p-5">
            <h2 className="card-title mb-4">Details</h2>
            <dl className="space-y-2 text-sm">
              <Row label="Grade group">{e.gradeGroup.name}</Row>
              <Row label="Starts">{formatDate(e.startDate)}</Row>
              <Row label="Expected end">{formatDate(e.expectedEndDate)}</Row>
              <Row label="Course fee">{formatInr(toPaise(e.courseFee))}</Row>
              <Row label="Discount">{toPaise(e.discountAmount) > 0 ? `${formatInr(toPaise(e.discountAmount))}${e.discountReason ? ` — ${e.discountReason}` : ""}` : "—"}</Row>
              <Row label="Instalments">{e.installmentMode === "EQUAL" ? "Equal split" : "Custom amounts"}</Row>
              <Row label="Created">{formatDateTime(e.createdAt)}{e.creator ? ` by ${e.creator.fullName}` : ""}</Row>
              {e.notes && <Row label="Notes">{e.notes}</Row>}
            </dl>
          </section>

          {manage && (
            <details className="card p-5">
              <summary className="cursor-pointer text-sm font-medium text-cyan-dark">Change enrolment status</summary>
              <ActionForm action={statusAction.bind(null, id)} className="mt-4 space-y-3">
                <Field label="Status" name="status">
                  <Select name="status" defaultValue={e.status} options={Object.entries(ENROLMENT_STATUS_LABELS).map(([k, v]) => ({ id: k, label: v }))} />
                </Field>
                <Field label="Reason" name="reason"><input name="reason" required className="input" /></Field>
                <p className="text-xs text-slate-500">Cancelling or completing removes the student from their batch. Payments are kept; record refunds separately.</p>
                <SubmitButton variant="secondary">Update status</SubmitButton>
              </ActionForm>
            </details>
          )}
        </aside>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-5 gap-2">
      <dt className="col-span-2 text-slate-500">{label}</dt>
      <dd className="col-span-3 text-slate-800">{children}</dd>
    </div>
  );
}
