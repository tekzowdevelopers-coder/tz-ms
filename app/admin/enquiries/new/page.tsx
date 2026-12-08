import { LeadForm } from "@/components/admissions/lead-form";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { branchOptions, courseOptions, gradeGroupOptions, staffOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, requirePortal } from "@/lib/permissions";
import { createLeadAction } from "../actions";

export const metadata = { title: "New enquiry · STEMHub" };

export default async function NewEnquiryPage() {
  const user = await requirePortal("admin");
  const branches = await branchOptions(user, ADMISSION_MANAGERS);
  if (!branches.length) return <NoAccess title="New enquiry" message="Enquiries are managed by branch admins." />;
  const [gradeGroups, courses, staff] = await Promise.all([
    gradeGroupOptions(),
    courseOptions(user),
    staffOptions(user.organizationId, branches.map((b) => b.id)),
  ]);
  return (
    <>
      <PageHeader title="New enquiry" description="Register a new enquiry from a parent" />
      <LeadForm
        action={createLeadAction}
        branches={branches}
        gradeGroups={gradeGroups}
        courses={courses}
        staff={staff}
        submitLabel="Save enquiry"
        cancelHref="/admin/enquiries"
      />
    </>
  );
}
