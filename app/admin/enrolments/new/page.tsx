import Link from "next/link";
import { EnrolmentForm } from "@/components/billing/enrolment-form";
import { NoAccess, UUID_RE, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { ENROLMENT_MANAGERS } from "@/lib/billing/constants";
import { branchPriceBook, packageCatalogue } from "@/lib/courses/service";
import { todayIst } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { gradeGroupOptions } from "@/lib/options";
import { assertBranchAccess, canAccessAny, requirePortal } from "@/lib/permissions";
import { getStudent, listStudents } from "@/lib/students/service";
import { createEnrolmentAction } from "../actions";

export const metadata = { title: "New enrolment · STEMHub" };

export default async function NewEnrolmentPage({ searchParams }: PageProps<"/admin/enrolments/new">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ENROLMENT_MANAGERS)) return <NoAccess title="New enrolment" message="Only branch admins can enrol students." />;
  const sp = await searchParams;
  const studentId = firstParam(sp.student);

  if (!studentId || !UUID_RE.test(studentId)) {
    const q = firstParam(sp.q)?.trim() || undefined;
    const { students } = q ? await listStudents(user, { q, page: 1 }) : { students: [] };
    return (
      <>
        <PageHeader eyebrow="Enrolments" title="New enrolment" description="Find the student to enrol. New students are added from Students or by converting an enquiry." />
        <div className="card max-w-3xl">
          <form className="flex gap-3 border-b border-slate-100 p-4" action="/admin/enrolments/new">
            <input name="q" defaultValue={q} placeholder="Student name, code or parent phone" className="input" aria-label="Search students" autoFocus />
            <button className="btn-primary">Search</button>
          </form>
          <ul className="divide-y divide-slate-100">
            {students.map((s) => (
              <li key={s.id}>
                <Link href={`/admin/enrolments/new?student=${s.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                  <span>
                    <span className="font-medium text-navy">{s.fullName}</span>
                    <span className="ml-2 font-mono text-xs text-slate-500">{s.studentCode}</span>
                  </span>
                  <span className="text-sm text-slate-500">{s.branch.branchName} →</span>
                </Link>
              </li>
            ))}
          </ul>
          {q && students.length === 0 && <EmptyState icon="students" title="No students found">Try another name or phone number.</EmptyState>}
          {!q && <EmptyState icon="enrolments" title="Search for a student">Or open a student profile and choose “Enrol in a course”.</EmptyState>}
        </div>
      </>
    );
  }

  const student = await getStudent(user, studentId).catch((e) => {
    if (e instanceof AppError) return null;
    throw e;
  });
  if (!student) return <NoAccess title="New enrolment" message="Student not found." />;
  try {
    await assertBranchAccess(user, student.branchId, ENROLMENT_MANAGERS);
  } catch {
    return <NoAccess title="New enrolment" message="You can't enrol students at this branch." />;
  }
  const [packages, grades, prices] = await Promise.all([packageCatalogue(user), gradeGroupOptions(), branchPriceBook(student.branchId)]);

  return (
    <>
      <PageHeader
        eyebrow="Enrolments"
        title={`Enrol ${student.fullName}`}
        description={`${student.studentCode} · ${student.branch.branchName}. The fee comes from the branch price on the start date.`}
        actions={<Link href={`/admin/students/${student.id}`} className="btn-secondary">Back to profile</Link>}
      />
      {packages.length === 0 ? (
        <div className="card"><EmptyState icon="courses" title="No packages available">Ask a Super Admin to set up courses and packages first.</EmptyState></div>
      ) : (
        <EnrolmentForm
          action={createEnrolmentAction}
          student={{ id: student.id, name: student.fullName, gradeGroupId: student.gradeGroup?.id ?? null }}
          packages={packages}
          grades={grades}
          prices={prices}
          today={todayIst()}
        />
      )}
    </>
  );
}
