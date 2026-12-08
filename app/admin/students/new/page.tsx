import { NewStudentForm } from "@/components/admissions/new-student-form";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { todayIst } from "@/lib/dates";
import { branchOptions, gradeGroupOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, requirePortal } from "@/lib/permissions";
import { createStudentAction } from "../actions";

export const metadata = { title: "New student · STEMHub" };

export default async function NewStudentPage() {
  const user = await requirePortal("admin");
  const branches = await branchOptions(user, ADMISSION_MANAGERS);
  if (!branches.length) return <NoAccess title="New student" message="Students are added by branch admins." />;
  return (
    <>
      <PageHeader title="New student" description="Direct admission without an enquiry. For enquiries, use “Convert to student” on the enquiry." />
      <NewStudentForm action={createStudentAction} branches={branches} gradeGroups={await gradeGroupOptions()} today={todayIst()} />
    </>
  );
}
