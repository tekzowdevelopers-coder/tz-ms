import Link from "next/link";
import { BatchCard } from "@/components/academics/batch-card";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { listBatches } from "@/lib/academics/service";
import { branchOptions, courseOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Batches · STEMHub" };

export default async function BatchesPage({ searchParams }: PageProps<"/admin/batches">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="Batches" message="You don't have access to batches." />;
  const sp = await searchParams;
  const [branches, courses] = await Promise.all([branchOptions(user, ["BRANCH_ADMIN"]), courseOptions(user)]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const courseId = courses.some((c) => c.id === firstParam(sp.course)) ? firstParam(sp.course) : undefined;
  const includeInactive = firstParam(sp.all) === "1";
  const batches = await listBatches(user, { branchId, courseId, includeInactive });

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Batches"
        description="Class groups, their schedule, instructor and students"
        actions={<Link href="/admin/batches/new" className="btn-primary">+ New batch</Link>}
      />
      <form className="mb-6 flex flex-wrap items-center gap-3" action="/admin/batches">
        {branches.length > 1 && (
          <select name="branch" defaultValue={branchId ?? ""} className="input max-w-52" aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        )}
        <select name="course" defaultValue={courseId ?? ""} className="input max-w-52" aria-label="Course">
          <option value="">All courses</option>
          {courses.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" name="all" value="1" defaultChecked={includeInactive} className="h-4 w-4 accent-cyan" /> Show finished batches
        </label>
        <button className="btn-secondary">Filter</button>
      </form>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {batches.map((b) => <BatchCard key={b.id} b={b} href={`/admin/batches/${b.id}`} />)}
      </div>
      {batches.length === 0 && (
        <div className="card"><EmptyState icon="batches" title="No batches yet">Create a batch, set its class days, then add enrolled students.</EmptyState></div>
      )}
    </>
  );
}
