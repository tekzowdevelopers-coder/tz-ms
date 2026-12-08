import { BatchCard } from "@/components/academics/batch-card";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { listBatches } from "@/lib/academics/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "My batches · STEMHub" };

export default async function InstructorBatchesPage() {
  const user = await requirePortal("instructor");
  const batches = await listBatches(user, { mine: true });
  return (
    <>
      <PageHeader title="My batches" description="Batches you teach" />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {batches.map((b) => <BatchCard key={b.id} b={b} href={`/instructor/batches/${b.id}`} />)}
      </div>
      {batches.length === 0 && <div className="card"><EmptyState icon="batches" title="No batches assigned">Your branch admin assigns batches to you.</EmptyState></div>}
    </>
  );
}
