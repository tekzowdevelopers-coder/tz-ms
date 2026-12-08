"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { FormMessage, SubmitButton, type ClientFormState, ManagedForm } from "@/components/forms/action-form";
import { Field } from "@/components/forms/field";
import { ParentFields } from "./parent-fields";
import { StudentFields } from "./student-fields";

type Option = { id: string; label: string };

export function NewStudentForm({
  action,
  branches,
  gradeGroups,
  today,
}: {
  action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  branches: Option[];
  gradeGroups: Option[];
  today: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [branchId, setBranchId] = useState(branches.length === 1 ? branches[0].id : "");
  const parentConflict = (state?.conflict as { kind?: string } | undefined)?.kind === "parent-matches";
  return (
    <ManagedForm state={state} action={formAction} className="card max-w-3xl space-y-8 p-6">
      <section className="space-y-4">
        <h2 className="card-title">Student</h2>
        <Field label="Branch" name="branchId" state={state}>
          <select name="branchId" required value={branchId} onChange={(e) => setBranchId(e.target.value)} className="input max-w-sm">
            {branches.length > 1 && <option value="">Select a branch</option>}
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.label}</option>
            ))}
          </select>
        </Field>
        <StudentFields state={state} gradeGroups={gradeGroups} defaults={{ admissionDate: today }} />
      </section>
      <section className="space-y-4">
        <h2 className="card-title">Parent</h2>
        <ParentFields state={state} />
      </section>
      <FormMessage state={parentConflict ? undefined : state} />
      <div className="flex gap-3">
        <SubmitButton>Create student</SubmitButton>
        <Link href="/admin/students" className="btn-secondary">Cancel</Link>
      </div>
    </ManagedForm>
  );
}

export function LinkParentForm({ action }: { action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState> }) {
  const [state, formAction] = useActionState(action, undefined);
  const parentConflict = (state?.conflict as { kind?: string } | undefined)?.kind === "parent-matches";
  return (
    <ManagedForm state={state} action={formAction} className="space-y-4">
      <ParentFields state={state} showPrimary />
      <FormMessage state={parentConflict ? undefined : state} />
      <SubmitButton variant="secondary">Link parent</SubmitButton>
    </ManagedForm>
  );
}
