import Link from "next/link";
import { PageHeader } from "@/components/shared/portal-shell";
import { listBranches } from "@/lib/branches/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Branches · STEMHub" };

export default async function BranchesPage() {
  const user = await requirePortal("admin");
  const branches = await listBranches(user);
  const canEdit = (id: string) => user.isSuperAdmin || user.roles.some((r) => r.branchId === id && r.role === "BRANCH_ADMIN");

  return (
    <>
      <PageHeader
        title="Branches"
        description={user.isSuperAdmin ? "All STEMHub branches" : "Branches you are assigned to"}
        actions={
          user.isSuperAdmin && (
            <Link href="/admin/branches/new" className="btn-primary">
              + New branch
            </Link>
          )
        }
      />
      <div className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Contact</th>
              <th className="text-right!">Students</th>
              <th className="text-right!">Batches</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {branches.map((b) => (
              <tr key={b.id}>
                <td className="font-mono text-xs font-semibold">{b.branchCode}</td>
                <td className="font-medium text-navy">{b.branchName}</td>
                <td>
                  <div>{b.phone ?? "—"}</div>
                  <div className="text-xs text-slate-400">{b.email}</div>
                </td>
                <td className="text-right">{b._count.students}</td>
                <td className="text-right">{b._count.batches}</td>
                <td>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      b.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {b.isActive ? "Active" : "Inactive"}
                  </span>
                </td>
                <td className="text-right">
                  {canEdit(b.id) && (
                    <Link href={`/admin/branches/${b.id}`} className="text-sm font-medium text-cyan-dark hover:underline">
                      Edit
                    </Link>
                  )}
                </td>
              </tr>
            ))}
            {branches.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-400">
                  No branches yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
