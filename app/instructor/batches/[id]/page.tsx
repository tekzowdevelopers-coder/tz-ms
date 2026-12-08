import { notFound } from "next/navigation";
import { BatchDetail } from "@/components/academics/batch-detail";
import { UUID_RE } from "@/components/shared/no-access";
import { getBatch } from "@/lib/academics/service";
import { AppError } from "@/lib/errors";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Batch · STEMHub" };

export default async function InstructorBatchPage({ params }: PageProps<"/instructor/batches/[id]">) {
  const user = await requirePortal("instructor");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const b = await getBatch(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  return <BatchDetail b={b} sessionBase="/instructor/sessions" />;
}
