import { BatchFields } from "@/components/academics/batch-fields";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { todayIst } from "@/lib/dates";
import { branchOptions, courseOptions, gradeGroupOptions, instructorRowOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { createBatchAction } from "../actions";

export const metadata = { title: "New batch · STEMHub" };

export default async function NewBatchPage() {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="New batch" message="Only branch admins can create batches." />;
  const [branches, courses, instructors, grades] = await Promise.all([branchOptions(user, ["BRANCH_ADMIN"]), courseOptions(user), instructorRowOptions(user), gradeGroupOptions()]);
  return (
    <>
      <PageHeader eyebrow="Batches" title="New batch" description="After saving, schedule its classes and add students." />
      <section className="card max-w-3xl p-6">
        <ActionForm action={createBatchAction} className="space-y-5">
          <BatchFields branches={branches} courses={courses} instructors={instructors} grades={grades} d={{ startDate: todayIst(), isActive: true }} />
          <SubmitButton>Create batch</SubmitButton>
        </ActionForm>
      </section>
    </>
  );
}
