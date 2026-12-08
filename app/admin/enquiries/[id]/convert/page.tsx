import { notFound, redirect } from "next/navigation";
import { ConvertForm } from "@/components/admissions/convert-form";
import { UUID_RE } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { todayIst } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { getLead } from "@/lib/leads/service";
import { gradeGroupOptions } from "@/lib/options";
import { requirePortal } from "@/lib/permissions";
import { findParentMatches, findStudentMatches } from "@/lib/students/service";
import { convertLeadAction } from "../../actions";

export const metadata = { title: "Convert enquiry · STEMHub" };

export default async function ConvertEnquiryPage({ params }: PageProps<"/admin/enquiries/[id]/convert">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const lead = await getLead(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  if (lead.status === "CONVERTED") redirect(`/admin/students/${lead.convertedStudentId}`);

  const [gradeGroups, students, parents] = await Promise.all([
    gradeGroupOptions(),
    findStudentMatches(user, lead.parentPhone),
    findParentMatches(user, lead.parentPhone),
  ]);
  return (
    <>
      <PageHeader title={`Convert ${lead.leadNumber} to a student`} description={`${lead.studentName} · ${lead.branch.branchName}`} />
      <ConvertForm
        action={convertLeadAction.bind(null, id)}
        gradeGroups={gradeGroups}
        studentMatches={students.map((s) => ({ id: s.id, fullName: s.fullName, studentCode: s.studentCode, branchName: s.branch.branchName }))}
        parentMatches={parents}
        lead={lead}
        today={todayIst()}
        cancelHref={`/admin/enquiries/${id}`}
      />
    </>
  );
}
