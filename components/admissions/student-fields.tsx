import type { ClientFormState } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";

type Option = { id: string; label: string };

export function StudentFields({
  state,
  gradeGroups,
  defaults = {},
}: {
  state: ClientFormState;
  gradeGroups: Option[];
  defaults?: Partial<Record<"fullName" | "dateOfBirth" | "schoolName" | "gradeGroupId" | "admissionDate", string | null>>;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Student name" name="fullName" state={state}>
        <input name="fullName" required defaultValue={defaults.fullName ?? ""} className="input" />
      </Field>
      <Field label="Date of birth" name="dateOfBirth" state={state}>
        <input name="dateOfBirth" type="date" defaultValue={defaults.dateOfBirth ?? ""} className="input" />
      </Field>
      <Field label="School" name="schoolName" state={state}>
        <input name="schoolName" defaultValue={defaults.schoolName ?? ""} className="input" />
      </Field>
      <Field label="Grade group" name="gradeGroupId" state={state}>
        <Select name="gradeGroupId" options={gradeGroups} defaultValue={defaults.gradeGroupId} placeholder="—" />
      </Field>
      <Field label="Admission date" name="admissionDate" state={state}>
        <input name="admissionDate" type="date" defaultValue={defaults.admissionDate ?? ""} className="input" />
      </Field>
    </div>
  );
}
