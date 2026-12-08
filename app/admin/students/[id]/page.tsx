import Link from "next/link";
import { notFound } from "next/navigation";
import { LinkParentForm } from "@/components/admissions/new-student-form";
import { StudentFields } from "@/components/admissions/student-fields";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { EnrolmentStatusBadge, StudentStatusBadge } from "@/components/shared/badges";
import { ENROLMENT_MANAGERS } from "@/lib/billing/constants";
import { financeFor } from "@/lib/billing/service";
import { formatInr, toPaise } from "@/lib/money";
import { firstParam, UUID_RE } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { formatDate, toDateInput } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { RELATIONSHIPS, STUDENT_STATUS_LABELS } from "@/lib/leads/constants";
import { gradeGroupOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, requirePortal } from "@/lib/permissions";
import { getStudent } from "@/lib/students/service";
import { linkParentAction, parentLoginAction, unlinkParentAction, updateParentAction, updateParentLinkAction, updateStudentAction } from "../actions";

export const metadata = { title: "Student · STEMHub" };

export default async function StudentPage({ params, searchParams }: PageProps<"/admin/students/[id]">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const student = await getStudent(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const canEdit = user.isSuperAdmin || user.roles.some((r) => r.branchId === student.branchId && ADMISSION_MANAGERS.includes(r.role));
  const gradeGroups = canEdit ? await gradeGroupOptions() : [];
  const justConverted = firstParam((await searchParams).converted) === "1";
  const canEnrol = user.isSuperAdmin || user.roles.some((r) => r.branchId === student.branchId && ENROLMENT_MANAGERS.includes(r.role));
  const finance = await financeFor(student.enrolments.map((e) => e.id));

  return (
    <>
      <PageHeader
        title={student.fullName}
        description={`${student.studentCode} · ${student.branch.branchName}`}
        actions={<StudentStatusBadge status={student.status} />}
      />
      {justConverted && (
        <p role="status" className="mb-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          Enquiry converted. The student profile and parent link are ready — enrol them in a course next.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card p-5 xl:col-span-1">
          <h2 className="card-title mb-4">Profile</h2>
          <dl className="space-y-3 text-sm">
            <Row label="Date of birth">{formatDate(student.dateOfBirth)}</Row>
            <Row label="School">{student.schoolName ?? "—"}</Row>
            <Row label="Grade group">{student.gradeGroup?.name ?? "—"}</Row>
            <Row label="Admitted">{formatDate(student.admissionDate)}</Row>
            <Row label="Enrolments">{student._count.enrolments}</Row>
            {student.convertedFrom.map((l) => (
              <Row key={l.id} label="From enquiry">
                <Link href={`/admin/enquiries/${l.id}`} className="link">{l.leadNumber}</Link>
              </Row>
            ))}
          </dl>
          {canEdit && (
            <details className="mt-5">
              <summary className="cursor-pointer text-sm font-medium text-cyan-dark">Edit profile</summary>
              <ActionForm action={updateStudentAction.bind(null, id)} className="mt-4 space-y-4">
                <StudentFields
                  state={undefined}
                  gradeGroups={gradeGroups}
                  defaults={{
                    fullName: student.fullName,
                    dateOfBirth: toDateInput(student.dateOfBirth),
                    schoolName: student.schoolName,
                    gradeGroupId: student.gradeGroupId,
                    admissionDate: toDateInput(student.admissionDate),
                  }}
                />
                <Field label="Status" name="status">
                  <Select name="status" defaultValue={student.status} options={Object.entries(STUDENT_STATUS_LABELS).map(([k, v]) => ({ id: k, label: v }))} />
                </Field>
                <SubmitButton>Save profile</SubmitButton>
              </ActionForm>
            </details>
          )}
        </section>

        <section className="card p-5 xl:col-span-2">
          <h2 className="card-title mb-4">Parents and guardians</h2>
          <ul className="divide-y divide-slate-100">
            {student.parents.map(({ parent, relationship, isPrimary, canViewFinance }) => (
              <li key={parent.id} className="py-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-navy">{parent.parentName}</span>
                  <span className="text-sm text-slate-500">{relationship}</span>
                  {isPrimary && <span className="rounded-full bg-cyan/15 px-2 py-0.5 text-xs font-medium text-navy">Primary</span>}
                  {!canViewFinance && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">No fee access</span>}
                  {parent.userId && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Has login</span>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-slate-600">
                  <span>{parent.phone}</span>
                  {parent.email && <span>{parent.email}</span>}
                  <WhatsAppButton phone={parent.phone} compact />
                </div>
                {parent.address && <p className="mt-1 text-sm text-slate-500">{parent.address}</p>}

                {canEdit && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium text-cyan-dark">Manage</summary>
                    <div className="mt-3 grid gap-6 lg:grid-cols-2">
                      <ActionForm action={updateParentLinkAction.bind(null, id, parent.id)} className="space-y-3">
                        <Field label="Relationship" name="relationship">
                          <Select name="relationship" defaultValue={relationship} options={RELATIONSHIPS} />
                        </Field>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="isPrimary" defaultChecked={isPrimary} className="h-4 w-4 accent-cyan" /> Primary contact
                        </label>
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="canViewFinance" defaultChecked={canViewFinance} className="h-4 w-4 accent-cyan" /> Can see fees and receipts
                        </label>
                        <SubmitButton variant="secondary">Save link</SubmitButton>
                      </ActionForm>
                      <ActionForm action={updateParentAction.bind(null, id, parent.id)} className="space-y-3">
                        <Field label="Name" name="parentName"><input name="parentName" required defaultValue={parent.parentName} className="input" /></Field>
                        <Field label="Phone" name="parentPhone"><input name="parentPhone" required defaultValue={parent.phone} className="input" /></Field>
                        <Field label="Email" name="parentEmail"><input name="parentEmail" type="email" defaultValue={parent.email ?? ""} className="input" /></Field>
                        <Field label="Address" name="parentAddress"><input name="parentAddress" defaultValue={parent.address ?? ""} className="input" /></Field>
                        <SubmitButton variant="secondary">Save contact details</SubmitButton>
                      </ActionForm>
                    </div>
                    <ActionForm action={parentLoginAction.bind(null, id, parent.id)} className="mt-4 rounded-lg bg-slate-50 p-3">
                      <p className="mb-2 text-sm font-medium text-navy">Parent portal login</p>
                      {parent.userId ? (
                        <p className="mb-2 text-xs text-slate-500">They already have a login. Issue a new temporary password if they forgot it.</p>
                      ) : (
                        <Field label="Email for sign-in" name="email"><input name="email" type="email" required defaultValue={parent.email ?? ""} className="input" /></Field>
                      )}
                      <div className="mt-2"><SubmitButton variant="secondary" pendingText="Working…">{parent.userId ? "Reset portal password" : "Create portal login"}</SubmitButton></div>
                    </ActionForm>
                    {student.parents.length > 1 && (
                      <ActionForm action={unlinkParentAction.bind(null, id, parent.id)} className="mt-3">
                        <SubmitButton variant="danger" pendingText="Removing…">Remove from this student</SubmitButton>
                      </ActionForm>
                    )}
                  </details>
                )}
              </li>
            ))}
          </ul>

          {canEdit && (
            <details className="mt-4 border-t border-slate-100 pt-4">
              <summary className="cursor-pointer text-sm font-medium text-cyan-dark">+ Link another parent or guardian</summary>
              <div className="mt-4">
                <LinkParentForm action={linkParentAction.bind(null, id)} />
              </div>
            </details>
          )}
        </section>
      <section className="card mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
          <h2 className="card-title">Course enrolments</h2>
          {canEnrol && student.status !== "ARCHIVED" && (
            <Link href={`/admin/enrolments/new?student=${student.id}`} className="btn-primary">+ Enrol in a course</Link>
          )}
        </div>
        <ul className="mt-3 divide-y divide-slate-100">
          {student.enrolments.map((e) => {
            const f = finance.get(e.id);
            return (
              <li key={e.id}>
                <Link href={`/admin/enrolments/${e.id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 px-5 py-4 hover:bg-slate-50">
                  <span className="min-w-56">
                    <span className="font-medium text-navy">{e.package.course.courseName} — {e.package.packageName}</span>
                    <span className="block font-mono text-xs text-slate-500">{e.enrolmentNumber}</span>
                  </span>
                  <span className="text-sm text-slate-600">{formatDate(e.startDate)} → {formatDate(e.expectedEndDate)}</span>
                  <span className="text-sm tabular-nums text-slate-600">Fee {formatInr(toPaise(e.finalFee))}</span>
                  <span className={`text-sm tabular-nums ${(f?.overdue ?? 0) > 0 ? "font-medium text-rose-600" : "text-slate-600"}`}>
                    {(f?.outstanding ?? 0) > 0 ? `Due ${formatInr(f!.outstanding)}` : "Fully paid"}
                  </span>
                  <span className="ml-auto"><EnrolmentStatusBadge status={e.status} /></span>
                </Link>
              </li>
            );
          })}
          {student.enrolments.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">Not enrolled in any course yet.</li>}
        </ul>
      </section>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="col-span-2 text-slate-800">{children}</dd>
    </div>
  );
}
