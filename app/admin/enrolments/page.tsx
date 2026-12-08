import Link from "next/link";
import type { EnrolmentStatus } from "@prisma/client";
import { EnrolmentStatusBadge } from "@/components/shared/badges";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState, ProgressBar } from "@/components/ui/stat-card";
import { ENROLMENT_MANAGERS, ENROLMENT_STATUS_LABELS, FINANCE_STAFF } from "@/lib/billing/constants";
import { listEnrolments } from "@/lib/billing/service";
import { formatDate } from "@/lib/dates";
import { formatInr, toPaise } from "@/lib/money";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Enrolments · STEMHub" };

export default async function EnrolmentsPage({ searchParams }: PageProps<"/admin/enrolments">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, FINANCE_STAFF)) return <NoAccess title="Enrolments" message="You don't have access to enrolments." />;
  const sp = await searchParams;
  const q = firstParam(sp.q)?.trim() || undefined;
  const raw = firstParam(sp.status);
  const status = raw && raw in ENROLMENT_STATUS_LABELS ? (raw as EnrolmentStatus) : undefined;
  const dues = firstParam(sp.dues) === "1";
  const branches = await branchOptions(user, FINANCE_STAFF);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const { enrolments, total, page, pageSize } = await listEnrolments(user, { q, status, branchId, dues, page: pageFromParam(sp.page) });

  return (
    <>
      <PageHeader
        eyebrow="Admissions"
        title="Enrolments"
        description="Course enrolments with fees, payments and balance due"
        actions={canAccessAny(user, ENROLMENT_MANAGERS) && <Link href="/admin/enrolments/new" className="btn-primary">+ New enrolment</Link>}
      />
      <div className="card">
        <form className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4" action="/admin/enrolments">
          <input name="q" defaultValue={q} placeholder="Enrolment no., student name or code" className="input max-w-sm" aria-label="Search" />
          <select name="status" defaultValue={status ?? ""} className="input max-w-40" aria-label="Status">
            <option value="">Any status</option>
            {Object.entries(ENROLMENT_STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {branches.length > 1 && (
            <select name="branch" defaultValue={branchId ?? ""} className="input max-w-52" aria-label="Branch">
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" name="dues" value="1" defaultChecked={dues} className="h-4 w-4 accent-cyan" /> Balance due only
          </label>
          <button className="btn-secondary">Filter</button>
        </form>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Enrolment</th>
                <th>Student</th>
                <th>Package</th>
                <th>Started</th>
                <th className="text-right">Final fee</th>
                <th className="w-48">Collected</th>
                <th className="text-right">Due</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {enrolments.map((e) => {
                const fee = toPaise(e.finalFee);
                const paid = e.finance?.paid ?? 0;
                const pct = fee > 0 ? (paid / fee) * 100 : 100;
                return (
                  <tr key={e.id}>
                    <td><Link href={`/admin/enrolments/${e.id}`} className="link font-mono text-xs">{e.enrolmentNumber}</Link></td>
                    <td>
                      <Link href={`/admin/students/${e.student.id}`} className="font-medium text-navy hover:underline">{e.student.fullName}</Link>
                      <div className="text-xs text-slate-500">{e.student.studentCode} · {e.branch.branchCode}</div>
                    </td>
                    <td>{e.package.course.courseName}<div className="text-xs text-slate-500">{e.package.packageName}</div></td>
                    <td>{formatDate(e.startDate)}</td>
                    <td className="text-right tabular-nums">{formatInr(fee)}</td>
                    <td>
                      <ProgressBar value={pct} tone={pct >= 100 ? "emerald" : "cyan"} label="Fee collected" />
                      <div className="mt-1 text-xs text-slate-500 tabular-nums">{formatInr(paid)}</div>
                    </td>
                    <td className="text-right tabular-nums">
                      {(e.finance?.outstanding ?? 0) > 0 ? (
                        <span className={(e.finance?.overdue ?? 0) > 0 ? "font-medium text-rose-600" : "text-navy"}>{formatInr(e.finance!.outstanding)}</span>
                      ) : (
                        <span className="text-emerald-600">Nil</span>
                      )}
                      {(e.finance?.overdue ?? 0) > 0 && <div className="text-xs text-rose-500">{formatInr(e.finance!.overdue)} overdue</div>}
                    </td>
                    <td><EnrolmentStatusBadge status={e.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {enrolments.length === 0 && <EmptyState icon="enrolments" title="No enrolments match">Enrol a student from their profile or with “New enrolment”.</EmptyState>}
        </div>
        <Pagination basePath="/admin/enrolments" params={{ q, status, branch: branchId, dues: dues ? "1" : undefined }} page={page} pageSize={pageSize} total={total} />
      </div>
    </>
  );
}
