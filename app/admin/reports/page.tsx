import { ColumnChart, TrendChart } from "@/components/charts/charts";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { StatCard } from "@/components/ui/stat-card";
import { PAYMENT_METHOD_LABELS } from "@/lib/billing/constants";
import { formatDate, todayIst } from "@/lib/dates";
import { formatInr } from "@/lib/money";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { REPORT_ROLES, financeReport } from "@/lib/reports/service";

export const metadata = { title: "Reports · STEMHub" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const shift = (iso: string, months: number) => {
  const d = new Date(`${iso.slice(0, 8)}01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

export default async function ReportsPage({ searchParams }: PageProps<"/admin/reports">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, [...REPORT_ROLES])) return <NoAccess title="Reports" message="You don't have access to finance reports." />;
  const sp = await searchParams;
  const today = todayIst();
  const monthStart = `${today.slice(0, 8)}01`;
  const presets = [
    { id: "month", label: "This month", from: monthStart, to: today },
    { id: "last", label: "Last month", from: shift(monthStart, -1), to: new Date(Date.parse(`${monthStart}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) },
    { id: "quarter", label: "Last 3 months", from: shift(monthStart, -2), to: today },
    { id: "fy", label: "This financial year", from: `${Number(today.slice(5, 7)) >= 4 ? today.slice(0, 4) : Number(today.slice(0, 4)) - 1}-04-01`, to: today },
  ];
  const preset = presets.find((p) => p.id === firstParam(sp.range));
  const from = preset?.from ?? (ISO.test(firstParam(sp.from) ?? "") ? firstParam(sp.from)! : monthStart);
  const to = preset?.to ?? (ISO.test(firstParam(sp.to) ?? "") ? firstParam(sp.to)! : today);
  const branches = await branchOptions(user, [...REPORT_ROLES]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const r = await financeReport(user, { from: from <= to ? from : to, to, branchId });
  if (!r) return <NoAccess title="Reports" message="No branches to report on." />;
  const qs = (extra: string) => `/admin/reports?${extra}${branchId ? `&branch=${branchId}` : ""}`;
  const t = r.totals;
  const conv = r.admissions.enquiries ? Math.round((r.admissions.converted / r.admissions.enquiries) * 100) : null;

  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title="Reports"
        description={`${formatDate(new Date(`${from}T00:00:00Z`))} – ${formatDate(new Date(`${to}T00:00:00Z`))}${branchId ? ` · ${branches.find((b) => b.id === branchId)?.label}` : " · all your branches"}`}
        actions={
          <a href={`/api/exports/finance?from=${from}&to=${to}${branchId ? `&branchId=${branchId}` : ""}`} className="btn-secondary">Download Excel</a>
        }
      />

      <div className="mb-6 flex flex-wrap items-end gap-2">
        {presets.map((p) => (
          <a key={p.id} href={qs(`range=${p.id}`)} className={`rounded-full border px-3 py-1.5 text-sm transition ${preset?.id === p.id || (!preset && !firstParam(sp.from) && p.id === "month") ? "border-cyan bg-cyan/10 font-medium text-navy" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}>
            {p.label}
          </a>
        ))}
        <form action="/admin/reports" className="ml-auto flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-500">From<input type="date" name="from" defaultValue={from} className="input py-1.5!" /></label>
          <label className="text-xs text-slate-500">To<input type="date" name="to" defaultValue={to} max={today} className="input py-1.5!" /></label>
          {branches.length > 1 && (
            <select name="branch" defaultValue={branchId ?? ""} className="input py-1.5!" aria-label="Branch">
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          )}
          <button className="btn-secondary py-1.5!">Apply</button>
        </form>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Revenue" value={formatInr(t.revenue)} hint={t.refunded ? `${formatInr(t.received)} received − ${formatInr(t.refunded)} refunded` : `${t.payments} payments`} icon="payments" tone="emerald" />
        <StatCard label="Expenses" value={formatInr(t.expenses)} hint="Approved only" icon="expenses" tone="amber" />
        <StatCard label="Net" value={formatInr(t.net)} hint={t.revenue ? `${Math.round((t.net / t.revenue) * 100)}% margin` : "—"} icon="reports" tone={t.net < 0 ? "rose" : "navy"} alert={t.net < 0} />
        <StatCard label="Outstanding fees" value={formatInr(t.outstanding)} hint={t.overdue ? `${formatInr(t.overdue)} overdue (today)` : "Nothing overdue"} icon="receipts" tone={t.overdue ? "rose" : "cyan"} href="/admin/payments" />
      </div>

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        <section className="card p-5">
          <h2 className="card-title mb-1">Revenue and expenses by month</h2>
          <p className="mb-4 text-xs text-slate-500">Six months to {formatDate(new Date(`${to}T00:00:00Z`))} · revenue is net of refunds</p>
          <TrendChart data={r.trend} xKey="month" series={[{ key: "revenue", label: "Revenue" }, { key: "expenses", label: "Expenses" }]} valueFormat="inr" />
        </section>
        <section className="card p-5">
          <h2 className="card-title mb-1">Branch comparison</h2>
          <p className="mb-4 text-xs text-slate-500">For the selected dates</p>
          <ColumnChart
            data={r.branches.map((b) => ({ branch: b.branchCode, revenue: b.revenue / 100, expenses: b.expenses / 100, net: b.net / 100 }))}
            xKey="branch"
            series={[{ key: "revenue", label: "Revenue" }, { key: "expenses", label: "Expenses" }, { key: "net", label: "Net" }]}
            valueFormat="inr"
          />
        </section>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card xl:col-span-2">
          <h2 className="card-title px-5 pt-5">By branch</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="table">
              <thead>
                <tr><th>Branch</th><th className="text-right">Received</th><th className="text-right">Refunds</th><th className="text-right">Expenses</th><th className="text-right">Net</th><th className="text-right">Outstanding</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {r.branches.map((b) => (
                  <tr key={b.id}>
                    <td className="font-medium text-navy">{b.branchName}</td>
                    <td className="text-right tabular-nums">{formatInr(b.received)}</td>
                    <td className="text-right tabular-nums text-rose-600">{b.refunded ? `−${formatInr(b.refunded)}` : "—"}</td>
                    <td className="text-right tabular-nums">{formatInr(b.expenses)}</td>
                    <td className={`text-right font-medium tabular-nums ${b.net < 0 ? "text-rose-600" : "text-navy"}`}>{formatInr(b.net)}</td>
                    <td className="text-right tabular-nums">{formatInr(b.outstanding)}{b.overdue > 0 && <div className="text-xs text-rose-500">{formatInr(b.overdue)} overdue</div>}</td>
                  </tr>
                ))}
              </tbody>
              {r.branches.length > 1 && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 font-semibold text-navy">
                    <td className="px-4 py-2">Total</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatInr(t.received)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{t.refunded ? `−${formatInr(t.refunded)}` : "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatInr(t.expenses)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatInr(t.net)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatInr(t.outstanding)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>

        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="card-title mb-3">Admissions</h2>
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-slate-50 py-3"><dd className="text-xl font-semibold text-navy tabular-nums">{r.admissions.enquiries}</dd><dt className="text-xs text-slate-500">Enquiries</dt></div>
              <div className="rounded-lg bg-slate-50 py-3"><dd className="text-xl font-semibold text-navy tabular-nums">{r.admissions.converted}</dd><dt className="text-xs text-slate-500">Converted{conv !== null ? ` (${conv}%)` : ""}</dt></div>
              <div className="rounded-lg bg-slate-50 py-3"><dd className="text-xl font-semibold text-navy tabular-nums">{r.admissions.enrolments}</dd><dt className="text-xs text-slate-500">Enrolments</dt></div>
            </dl>
          </section>
          <section className="card p-5">
            <h2 className="card-title mb-3">Payments by method</h2>
            <ul className="space-y-2 text-sm">
              {r.byMethod.map((m) => (
                <li key={m.method} className="flex justify-between"><span className="text-slate-600">{PAYMENT_METHOD_LABELS[m.method] ?? m.method} <span className="text-xs text-slate-400">({m.count})</span></span><span className="font-medium text-navy tabular-nums">{formatInr(m.total)}</span></li>
              ))}
              {r.byMethod.length === 0 && <li className="text-slate-400">No payments in this range</li>}
            </ul>
          </section>
          <section className="card p-5">
            <h2 className="card-title mb-3">Expenses by category</h2>
            <ul className="space-y-2 text-sm">
              {r.byCategory.map((c) => (
                <li key={c.category}>
                  <div className="flex justify-between"><span className="text-slate-600">{c.category}</span><span className="font-medium text-navy tabular-nums">{formatInr(c.total)}</span></div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#257de0]" style={{ width: `${t.expenses ? (c.total / t.expenses) * 100 : 0}%` }} /></div>
                </li>
              ))}
              {r.byCategory.length === 0 && <li className="text-slate-400">No approved expenses in this range</li>}
            </ul>
          </section>
        </div>
      </div>
    </>
  );
}
