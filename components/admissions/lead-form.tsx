"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton, type ClientFormState, ManagedForm } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { LEAD_SOURCES, LEAD_STATUS_LABELS } from "@/lib/leads/constants";

type Option = { id: string; label: string };
type Staff = Option & { branchIds: string[] };
type Defaults = Partial<Record<
  "branchId" | "studentName" | "parentName" | "parentPhone" | "parentEmail" | "schoolName" | "gradeGroupId" |
  "interestedCourseId" | "source" | "assignedTo" | "nextFollowUpAt" | "notes", string | null>>;
type Duplicate = { id: string; leadNumber: string; studentName: string; status: keyof typeof LEAD_STATUS_LABELS; branchName: string };

export function LeadForm({
  action,
  branches,
  gradeGroups,
  courses,
  staff,
  defaults = {},
  submitLabel,
  cancelHref,
}: {
  action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  branches: Option[];
  gradeGroups: Option[];
  courses: Option[];
  staff: Staff[];
  defaults?: Defaults;
  submitLabel: string;
  cancelHref: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [branchId, setBranchId] = useState(defaults.branchId ?? (branches.length === 1 ? branches[0].id : ""));
  const conflict = state?.conflict as { kind?: string; items?: Duplicate[] } | undefined;
  const duplicates = conflict?.kind === "duplicate-leads" ? conflict.items ?? [] : [];
  const staffForBranch = staff.filter((s) => s.branchIds.includes(branchId));

  return (
    <ManagedForm state={state} action={formAction} className="card max-w-3xl space-y-6 p-6">
      <section className="grid gap-5 sm:grid-cols-2">
        <Field label="Branch" name="branchId" state={state}>
          <select name="branchId" required value={branchId} onChange={(e) => setBranchId(e.target.value)} className="input">
            {branches.length > 1 && <option value="">Select a branch</option>}
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Source" name="source" state={state}>
          <Select name="source" options={LEAD_SOURCES} defaultValue={defaults.source} placeholder="—" />
        </Field>
      </section>

      <section className="grid gap-5 sm:grid-cols-2">
        <h2 className="card-title sm:col-span-2">Student</h2>
        <Field label="Student name" name="studentName" state={state}>
          <input name="studentName" required defaultValue={defaults.studentName ?? ""} className="input" />
        </Field>
        <Field label="School" name="schoolName" state={state}>
          <input name="schoolName" defaultValue={defaults.schoolName ?? ""} className="input" />
        </Field>
        <Field label="Grade group" name="gradeGroupId" state={state}>
          <Select name="gradeGroupId" options={gradeGroups} defaultValue={defaults.gradeGroupId} placeholder="—" />
        </Field>
        <Field label="Interested course" name="interestedCourseId" state={state}>
          <Select name="interestedCourseId" options={courses} defaultValue={defaults.interestedCourseId} placeholder="—" />
        </Field>
      </section>

      <section className="grid gap-5 sm:grid-cols-3">
        <h2 className="card-title sm:col-span-3">Parent</h2>
        <Field label="Parent name" name="parentName" state={state}>
          <input name="parentName" required defaultValue={defaults.parentName ?? ""} className="input" />
        </Field>
        <Field label="Phone" name="parentPhone" state={state}>
          <input name="parentPhone" type="tel" required defaultValue={defaults.parentPhone ?? ""} className="input" placeholder="98xxxxxxxx" />
        </Field>
        <Field label="Email" name="parentEmail" state={state}>
          <input name="parentEmail" type="email" defaultValue={defaults.parentEmail ?? ""} className="input" />
        </Field>
      </section>

      <section className="grid gap-5 sm:grid-cols-2">
        <h2 className="card-title sm:col-span-2">Follow-up</h2>
        <Field label="Assigned to" name="assignedTo" state={state}>
          <select name="assignedTo" defaultValue={defaults.assignedTo ?? ""} className="input" key={branchId}>
            <option value="">Unassigned</option>
            {staffForBranch.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Next follow-up (IST)" name="nextFollowUpAt" state={state}>
          <input name="nextFollowUpAt" type="datetime-local" defaultValue={defaults.nextFollowUpAt ?? ""} className="input" />
        </Field>
        <Field label="Notes" name="notes" className="sm:col-span-2" state={state}>
          <textarea name="notes" rows={3} defaultValue={defaults.notes ?? ""} className="input" />
        </Field>
      </section>

      {duplicates.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">Open enquiries already use this phone number:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {duplicates.map((d) => (
              <li key={d.id}>
                <Link href={`/admin/enquiries/${d.id}`} className="link" target="_blank">{d.leadNumber}</Link> · {d.studentName} ·{" "}
                {LEAD_STATUS_LABELS[d.status]} · {d.branchName}
              </li>
            ))}
          </ul>
          <label className="mt-3 flex items-center gap-2">
            <input type="checkbox" name="allowDuplicate" className="h-4 w-4 accent-cyan" />
            This is a different enquiry (e.g. a sibling) – save it anyway
          </label>
        </div>
      )}

      <FormMessage state={duplicates.length ? undefined : state} />
      <div className="flex gap-3">
        <SubmitButton>{submitLabel}</SubmitButton>
        <Link href={cancelHref} className="btn-secondary">Cancel</Link>
      </div>
    </ManagedForm>
  );
}
