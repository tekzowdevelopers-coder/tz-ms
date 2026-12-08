import Link from "next/link";
import type { ApprovalStatus } from "@prisma/client";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState, StatCard } from "@/components/ui/stat-card";
import { PAYMENT_METHODS } from "@/lib/billing/constants";
import { formatDate, todayIst } from "@/lib/dates";
import { EXPENSE_STAFF, canApproveExpense, expenseCategories, listExpenses } from "@/lib/expenses/service";
import { formatInr, toPaise } from "@/lib/money";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { createCategoryAction, createExpenseAction, decideExpenseAction, toggleCategoryAction } from "./actions";

export const metadata = { title: "Expenses · STEMHub" };

const STATUS = {
  PENDING: ["bg-amber-50 text-amber-700", "Pending approval"],
  APPROVED: ["bg-emerald-50 text-emerald-700", "Approved"],
  REJECTED: ["bg-slate-100 text-slate-500", "Rejected"],
} as const;

export default async function ExpensesPage({ searchParams }: PageProps<"/admin/expenses">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, [...EXPENSE_STAFF])) return <NoAccess title="Expenses" message="You don't have access to expenses." />;
  const sp = await searchParams;
  const today = todayIst();
  const branches = await branchOptions(user, [...EXPENSE_STAFF]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const raw = firstParam(sp.status);
  const status = raw && raw in STATUS ? (raw as ApprovalStatus) : undefined;
  const from = firstParam(sp.from) || `${today.slice(0, 8)}01`;
  const to = firstParam(sp.to) || today;
  const [categories, allCategories, data] = await Promise.all([
    expenseCategories(user),
    user.isSuperAdmin ? expenseCategories(user, true) : Promise.resolve([]),
    listExpenses(user, { branchId, status, from, to, categoryId: firstParam(sp.category) || undefined, page: pageFromParam(sp.page) }),
  ]);

  return (
    <>
      <PageHeader eyebrow="Finance" title="Expenses" description="Branch spending. Only approved expenses count in reports." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Approved in range" value={formatInr(data.approvedTotal)} hint={`${formatDate(new Date(`${from}T00:00:00Z`))} – ${formatDate(new Date(`${to}T00:00:00Z`))}`} icon="expenses" tone="navy" />
        <StatCard label="Waiting for approval" value={formatInr(data.pendingTotal)} hint={`${data.pendingCount} expense${data.pendingCount === 1 ? "" : "s"}`} icon="audit" tone="amber" alert={data.pendingCount > 0} href={`/admin/expenses?status=PENDING&from=${from}&to=${to}`} />
        <StatCard label="Entries" value={data.total} hint="Matching the filters" icon="reports" tone="cyan" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card xl:col-span-2">
          <form className="flex flex-wrap items-end gap-3 border-b border-slate-100 p-4" action="/admin/expenses">
            {branches.length > 1 && (
              <select name="branch" defaultValue={branchId ?? ""} className="input max-w-44" aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            )}
            <select name="status" defaultValue={status ?? ""} className="input max-w-44" aria-label="Status">
              <option value="">Any status</option>
              {Object.entries(STATUS).map(([k, [, l]]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <select name="category" defaultValue={firstParam(sp.category) ?? ""} className="input max-w-44" aria-label="Category">
              <option value="">All categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.categoryName}</option>)}
            </select>
            <label className="text-xs text-slate-500">From<input type="date" name="from" defaultValue={from} className="input" /></label>
            <label className="text-xs text-slate-500">To<input type="date" name="to" defaultValue={to} className="input" /></label>
            <button className="btn-secondary">Filter</button>
          </form>
          <ul className="divide-y divide-slate-100">
            {data.expenses.map((e) => {
              const [tone, label] = STATUS[e.approvalStatus];
              const approver = canApproveExpense(user, e.branchId);
              return (
                <li key={e.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="min-w-52 flex-1">
                      <span className="font-medium text-navy">{e.description}</span>
                      <span className="block text-xs text-slate-500">
                        {e.expenseNumber} · {e.category.categoryName} · {e.branch.branchCode} · {formatDate(e.expenseDate)}
                        {e.vendorName ? ` · ${e.vendorName}` : ""}
                      </span>
                    </span>
                    <span className="font-semibold text-navy tabular-nums">{formatInr(toPaise(e.amount))}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    By {e.creator?.fullName ?? "—"}{e.approver && e.approvalStatus !== "PENDING" ? ` · ${e.approvalStatus === "APPROVED" ? "approved" : "rejected"} by ${e.approver.fullName}` : ""}
                  </p>
                  {approver && e.approvalStatus !== "REJECTED" && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs font-medium text-cyan-dark">{e.approvalStatus === "PENDING" ? "Review" : "Void…"}</summary>
                      <div className="mt-2 flex flex-wrap items-end gap-2">
                        {e.approvalStatus === "PENDING" && (e.createdBy !== user.id || user.isSuperAdmin) && (
                          <ActionForm action={decideExpenseAction.bind(null, e.id)}>
                            <input type="hidden" name="decision" value="APPROVED" />
                            <SubmitButton pendingText="…">Approve</SubmitButton>
                          </ActionForm>
                        )}
                        <ActionForm action={decideExpenseAction.bind(null, e.id)} className="flex items-end gap-2">
                          <input type="hidden" name="decision" value="REJECTED" />
                          <Field label="Reason" name="reason"><input name="reason" required className="input" /></Field>
                          <SubmitButton variant="danger" pendingText="…">{e.approvalStatus === "PENDING" ? "Reject" : "Void expense"}</SubmitButton>
                        </ActionForm>
                      </div>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
          {data.expenses.length === 0 && <EmptyState icon="expenses" title="No expenses in this range" />}
          <Pagination basePath="/admin/expenses" params={{ branch: branchId, status, from, to, category: firstParam(sp.category) }} page={data.page} pageSize={data.pageSize} total={data.total} />
        </section>

        <aside className="space-y-6">
          <section className="card p-5">
            <h2 className="card-title mb-1">Record an expense</h2>
            <p className="mb-4 text-xs text-slate-500">{canAccessAny(user, ["BRANCH_ADMIN"]) ? "Your expenses are approved immediately." : "A branch admin approves expenses you record."}</p>
            <ActionForm action={createExpenseAction} className="space-y-3">
              <Field label="Branch" name="branchId"><Select name="branchId" options={branches} defaultValue={branchId ?? branches[0]?.id} required /></Field>
              <Field label="Category" name="categoryId"><Select name="categoryId" options={categories.map((c) => ({ id: c.id, label: c.categoryName }))} placeholder="Choose…" required /></Field>
              <Field label="Description" name="description"><input name="description" required className="input" placeholder="e.g. Arduino kits for batch B" /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Amount (₹)" name="amount"><input name="amount" inputMode="decimal" required className="input" /></Field>
                <Field label="Date" name="expenseDate"><input type="date" name="expenseDate" required defaultValue={today} max={today} className="input" /></Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Paid by" name="paymentMethod"><Select name="paymentMethod" options={PAYMENT_METHODS.map((m) => ({ id: m.label, label: m.label }))} placeholder="—" /></Field>
                <Field label="Vendor" name="vendorName"><input name="vendorName" className="input" /></Field>
              </div>
              <SubmitButton>Save expense</SubmitButton>
            </ActionForm>
          </section>

          {user.isSuperAdmin && (
            <details className="card p-5">
              <summary className="cursor-pointer text-sm font-medium text-cyan-dark">Expense categories</summary>
              <ul className="mt-3 space-y-1">
                {allCategories.map((c) => (
                  <li key={c.id} className="flex items-center justify-between text-sm">
                    <span className={c.isActive ? "text-slate-700" : "text-slate-400 line-through"}>{c.categoryName}</span>
                    <ActionForm action={toggleCategoryAction.bind(null, c.id)}>
                      <SubmitButton variant="secondary" pendingText="…" className="px-2! py-0.5! text-xs">{c.isActive ? "Hide" : "Restore"}</SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
              <ActionForm action={createCategoryAction} className="mt-3 flex items-end gap-2">
                <Field label="New category" name="categoryName" className="flex-1"><input name="categoryName" required className="input" /></Field>
                <SubmitButton variant="secondary">Add</SubmitButton>
              </ActionForm>
            </details>
          )}
          <p className="px-1 text-xs text-slate-400">
            Need totals by month or branch? See <Link href="/admin/reports" className="link">Reports</Link>.
          </p>
        </aside>
      </div>
    </>
  );
}
