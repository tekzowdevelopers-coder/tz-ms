import { notFound } from "next/navigation";
import { BatchDetail } from "@/components/academics/batch-detail";
import { UUID_RE } from "@/components/shared/no-access";
import { eligibleEnrolments, getBatch } from "@/lib/academics/service";
import { AppError } from "@/lib/errors";
import { courseOptions, gradeGroupOptions, instructorRowOptions } from "@/lib/options";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Batch · STEMHub" };

export default async function BatchPage({ params }: PageProps<"/admin/batches/[id]">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const b = await getBatch(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const isAdmin = user.isSuperAdmin || user.roles.some((r) => r.branchId === b.branchId && r.role === "BRANCH_ADMIN");
  if (!isAdmin) return <BatchDetail b={b} sessionBase="/admin/sessions" />;
  const [eligible, courses, instructors, grades] = await Promise.all([eligibleEnrolments(b), courseOptions(user), instructorRowOptions(user), gradeGroupOptions()]);
  return (
    <BatchDetail
      b={b}
      sessionBase="/admin/sessions"
      admin={{ eligible, courses, instructors: instructors.filter((i) => i.branchId === b.branchId), grades }}
    />
  );
}
