import Link from "next/link";
import type { StudentStatus } from "@prisma/client";
import { StudentStatusBadge } from "@/components/shared/badges";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { formatDate } from "@/lib/dates";
import { STUDENT_STATUS_LABELS } from "@/lib/leads/constants";
import { branchOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, STUDENT_VIEWERS, canAccessAny, requirePortal } from "@/lib/permissions";
import { listStudents } from "@/lib/students/service";

export const metadata = { title: "Students · STEMHub" };

export default async function StudentsPage({ searchParams }: PageProps<"/admin/students">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, STUDENT_VIEWERS)) return <NoAccess title="Students" message="You don't have access to student records." />;

  const sp = await searchParams;
  const q = firstParam(sp.q)?.trim() || undefined;
  const rawStatus = firstParam(sp.status);
  const status = rawStatus && rawStatus in STUDENT_STATUS_LABELS ? (rawStatus as StudentStatus) : undefined;
  const branches = await branchOptions(user, STUDENT_VIEWERS);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const { students, total, page, pageSize } = await listStudents(user, { q, status, branchId, page: pageFromParam(sp.page) });

  return (
    <>
      <PageHeader
        title="Students"
        description="Student profiles and linked parents"
        actions={
          <>
            <a href={`/api/exports/students?${new URLSearchParams({ ...(branchId ? { branchId } : {}), ...(status ? { status } : {}) })}`} className="btn-secondary">Export Excel</a>
            {canAccessAny(user, ADMISSION_MANAGERS) && <Link href="/admin/students/new" className="btn-primary">+ New student</Link>}
          </>
        }
      />
      <div className="card">
        <form className="flex flex-wrap gap-3 border-b border-slate-100 p-4" action="/admin/students">
          <input name="q" defaultValue={q} placeholder="Search name, code, school, parent or phone" className="input max-w-sm" aria-label="Search" />
          <select name="status" defaultValue={status ?? ""} className="input max-w-40" aria-label="Status">
            <option value="">Any status</option>
            {Object.entries(STUDENT_STATUS_LABELS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
          {branches.length > 1 && (
            <select name="branch" defaultValue={branchId ?? ""} className="input max-w-52" aria-label="Branch">
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.label}</option>
              ))}
            </select>
          )}
          <button className="btn-secondary">Filter</button>
        </form>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Student</th>
                <th>Primary parent</th>
                <th>Branch</th>
                <th>Admitted</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {students.map((s) => {
                const parent = s.parents[0]?.parent;
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td><Link href={`/admin/students/${s.id}`} className="link font-mono text-xs">{s.studentCode}</Link></td>
                    <td>
                      <Link href={`/admin/students/${s.id}`} className="font-medium text-navy hover:underline">{s.fullName}</Link>
                      <div className="text-xs text-slate-500">{[s.gradeGroup?.name, s.schoolName].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td>{parent ? <>{parent.parentName}<div className="text-xs text-slate-500">{parent.phone}</div></> : "—"}</td>
                    <td>{s.branch.branchName}</td>
                    <td>{formatDate(s.admissionDate)}</td>
                    <td><StudentStatusBadge status={s.status} /></td>
                  </tr>
                );
              })}
              {students.length === 0 && (
                <tr><td colSpan={6} className="py-10 text-center text-slate-400">No students match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/admin/students" params={{ q, status, branch: branchId }} page={page} pageSize={pageSize} total={total} />
      </div>
    </>
  );
}
