import { Field, Select } from "@/components/forms/field";
import { WEEKDAYS } from "@/lib/academics/constants";

type Opt = { id: string; label: string };

/** Batch form fields shared by "new batch" and "edit batch". */
export function BatchFields({
  branches,
  courses,
  instructors,
  grades,
  d = {},
  lockBranch,
}: {
  branches: Opt[];
  courses: Opt[];
  instructors: Opt[];
  grades: Opt[];
  d?: Partial<{ branchId: string; courseId: string; batchName: string; instructorId: string | null; gradeGroupId: string | null; startDate: string; endDate: string; capacity: number | null; classDays: string[]; startTime: string; endTime: string; isActive: boolean }>;
  lockBranch?: boolean;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Batch name" name="batchName" className="sm:col-span-2">
        <input name="batchName" required defaultValue={d.batchName} className="input" placeholder="Robotics · Sat & Sun 10 AM" />
      </Field>
      {lockBranch ? (
        <input type="hidden" name="branchId" value={d.branchId} />
      ) : (
        <Field label="Branch" name="branchId"><Select name="branchId" options={branches} defaultValue={d.branchId ?? branches[0]?.id} required /></Field>
      )}
      <Field label="Course" name="courseId"><Select name="courseId" options={courses} defaultValue={d.courseId} required /></Field>
      <Field label="Instructor" name="instructorId"><Select name="instructorId" options={instructors} defaultValue={d.instructorId} placeholder="Not assigned" /></Field>
      <Field label="Grade group" name="gradeGroupId"><Select name="gradeGroupId" options={grades} defaultValue={d.gradeGroupId} placeholder="Mixed" /></Field>
      <Field label="Starts" name="startDate"><input type="date" name="startDate" required defaultValue={d.startDate} className="input" /></Field>
      <Field label="Ends" name="endDate" hint="Optional"><input type="date" name="endDate" defaultValue={d.endDate} className="input" /></Field>
      <fieldset className="sm:col-span-2">
        <legend className="label">Class days</legend>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((w) => (
            <label key={w.id} className="cursor-pointer">
              <input type="checkbox" name="classDays" value={w.id} defaultChecked={d.classDays?.includes(w.id)} className="peer sr-only" />
              <span className="inline-block rounded-full border border-slate-200 px-3 py-1.5 text-sm text-slate-600 transition peer-checked:border-cyan peer-checked:bg-cyan/10 peer-checked:font-medium peer-checked:text-navy peer-focus-visible:ring-2 peer-focus-visible:ring-cyan">
                {w.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid grid-cols-3 gap-3 sm:col-span-2">
        <Field label="Start time" name="startTime"><input type="time" name="startTime" defaultValue={d.startTime} className="input" /></Field>
        <Field label="End time" name="endTime"><input type="time" name="endTime" defaultValue={d.endTime} className="input" /></Field>
        <Field label="Capacity" name="capacity"><input type="number" min={1} name="capacity" defaultValue={d.capacity ?? undefined} className="input" placeholder="12" /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name="isActive" defaultChecked={d.isActive ?? true} className="h-4 w-4 accent-cyan" /> Batch is running
      </label>
    </div>
  );
}
