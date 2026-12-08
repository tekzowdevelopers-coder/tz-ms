"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton, type ClientFormState, ManagedForm } from "@/components/forms/action-form";
import { ParentFields, type ParentMatch } from "./parent-fields";
import { StudentFields } from "./student-fields";

type Option = { id: string; label: string };
type StudentMatch = { id: string; fullName: string; studentCode: string; branchName: string };

export function ConvertForm({
  action,
  gradeGroups,
  studentMatches,
  parentMatches,
  lead,
  today,
  cancelHref,
}: {
  action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  gradeGroups: Option[];
  studentMatches: StudentMatch[];
  parentMatches: ParentMatch[];
  lead: { studentName: string; schoolName: string | null; gradeGroupId: string | null; parentName: string; parentPhone: string; parentEmail: string | null };
  today: string;
  cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [studentChoice, setStudentChoice] = useState("new");
  const existingStudent = studentMatches.find((s) => s.id === studentChoice);

  return (
    <ManagedForm state={state} action={formAction} className="card max-w-3xl space-y-8 p-6">
      <section className="space-y-4">
        <h2 className="card-title">Student</h2>
        {studentMatches.length > 0 && (
          <fieldset className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm">
            <legend className="px-1 font-medium text-amber-900">Students already linked to this phone number</legend>
            <p className="mb-2 text-amber-900">If this enquiry is for one of them, link it instead of creating a duplicate profile.</p>
            <div className="space-y-2">
              {studentMatches.map((s) => (
                <label key={s.id} className="flex items-center gap-2">
                  <input type="radio" name="studentChoice" value={s.id} checked={studentChoice === s.id} onChange={() => setStudentChoice(s.id)} className="accent-cyan" />
                  Existing student: <strong>{s.fullName}</strong> ({s.studentCode}, {s.branchName})
                </label>
              ))}
              <label className="flex items-center gap-2">
                <input type="radio" name="studentChoice" value="new" checked={studentChoice === "new"} onChange={() => setStudentChoice("new")} className="accent-cyan" />
                Create a new student profile
              </label>
            </div>
          </fieldset>
        )}
        <input type="hidden" name="studentMode" value={existingStudent ? "EXISTING" : "NEW"} />
        {existingStudent && <input type="hidden" name="existingStudentId" value={existingStudent.id} />}
        {!existingStudent && (
          <StudentFields
            state={state}
            gradeGroups={gradeGroups}
            defaults={{ fullName: lead.studentName, schoolName: lead.schoolName, gradeGroupId: lead.gradeGroupId, admissionDate: today }}
          />
        )}
      </section>

      <section className="space-y-4">
        <h2 className="card-title">Parent</h2>
        <ParentFields
          state={state}
          matches={parentMatches}
          defaults={{ parentName: lead.parentName, parentPhone: lead.parentPhone, parentEmail: lead.parentEmail }}
        />
      </section>

      <p className="text-sm text-slate-500">
        Course enrolment, fees and instalments are set up in the next step (Phase 3 – billing).
      </p>
      <FormMessage state={state?.conflict && (state.conflict as { kind?: string }).kind === "parent-matches" ? undefined : state} />
      <div className="flex gap-3">
        <SubmitButton pendingText="Converting…">{existingStudent ? "Link to existing student" : "Create student"}</SubmitButton>
        <Link href={cancelHref} className="btn-secondary">Cancel</Link>
      </div>
    </ManagedForm>
  );
}
