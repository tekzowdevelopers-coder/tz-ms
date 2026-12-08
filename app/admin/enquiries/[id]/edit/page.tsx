import { notFound, redirect } from "next/navigation";
import { LeadForm } from "@/components/admissions/lead-form";
import { UUID_RE } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { toIstInput } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { getLead } from "@/lib/leads/service";
import { branchOptions, courseOptions, gradeGroupOptions, staffOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, requirePortal } from "@/lib/permissions";
import { updateLeadAction } from "../../actions";

export const metadata = { title: "Edit enquiry · STEMHub" };

export default async function EditEnquiryPage({ params }: PageProps<"/admin/enquiries/[id]/edit">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const lead = await getLead(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  if (lead.status === "CONVERTED") redirect(`/admin/enquiries/${id}`);

  const branches = await branchOptions(user, ADMISSION_MANAGERS);
  const [gradeGroups, courses, staff] = await Promise.all([
    gradeGroupOptions(),
    courseOptions(user),
    staffOptions(user.organizationId, branches.map((b) => b.id)),
  ]);
  return (
    <>
      <PageHeader title={`Edit ${lead.leadNumber}`} />
      <LeadForm
        action={updateLeadAction.bind(null, id)}
        branches={branches}
        gradeGroups={gradeGroups}
        courses={courses}
        staff={staff}
        defaults={{ ...lead, nextFollowUpAt: toIstInput(lead.nextFollowUpAt) }}
        submitLabel="Save changes"
        cancelHref={`/admin/enquiries/${id}`}
      />
    </>
  );
}
