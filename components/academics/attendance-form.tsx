"use client";

import { useActionState, useState } from "react";
import { FieldError, FormMessage, ManagedForm, SubmitButton, type ClientFormState } from "@/components/forms/action-form";
import { ATTENDANCE_STATUSES } from "@/lib/academics/constants";

type Row = {
  enrolmentId: string;
  name: string;
  code: string;
  saved: string | null;
  completed: number;
  total: number;
  correction?: string | null;
  markedBy?: string | null;
};

/** One-tap attendance: segmented status buttons per student, "all present" shortcut, correction reason on change. */
export function AttendanceForm({
  action,
  rows,
  topic,
  disabled,
}: {
  action: (s: ClientFormState, fd: FormData) => Promise<ClientFormState>;
  rows: Row[];
  topic: string;
  disabled?: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const [marks, setMarks] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((r) => [r.enrolmentId, r.saved ?? ""])));
  const changedSaved = rows.filter((r) => r.saved && marks[r.enrolmentId] !== r.saved).length;
  const missing = rows.filter((r) => !marks[r.enrolmentId]).length;
  const counts = Object.fromEntries(ATTENDANCE_STATUSES.map((s) => [s.id, rows.filter((r) => marks[r.enrolmentId] === s.id).length]));

  if (disabled) return <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-500">{disabled}</p>;

  return (
    <ManagedForm state={state} action={formAction} className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.enrolmentId, marks[r.enrolmentId] || "PRESENT"])))} className="btn-secondary py-1.5! text-sm">
          Mark the rest present
        </button>
        <span className="ml-auto flex flex-wrap gap-3 text-xs text-slate-500">
          {ATTENDANCE_STATUSES.slice(0, 3).map((s) => (
            <span key={s.id}>{s.label}: <strong className="text-navy tabular-nums">{counts[s.id]}</strong></span>
          ))}
          {missing > 0 && <span className="text-amber-600">{missing} not marked</span>}
        </span>
      </div>
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
        {rows.map((r) => (
          <li key={r.enrolmentId} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-navy/8 text-xs font-semibold text-navy">
              {r.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
            </span>
            <span className="min-w-40 flex-1">
              <span className="block font-medium text-navy">{r.name}</span>
              <span className="text-xs text-slate-500">{r.code} · {r.completed}/{r.total} sessions</span>
              {r.correction && <span className="block text-xs text-amber-600">Corrected: {r.correction}</span>}
            </span>
            <input type="hidden" name={`att_${r.enrolmentId}`} value={marks[r.enrolmentId]} />
            <span role="radiogroup" aria-label={`Attendance for ${r.name}`} className="flex gap-1">
              {ATTENDANCE_STATUSES.map((s) => {
                const on = marks[r.enrolmentId] === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    title={s.label}
                    onClick={() => setMarks({ ...marks, [r.enrolmentId]: s.id })}
                    className={`h-9 min-w-9 rounded-lg border px-2 text-xs font-semibold transition ${on ? s.tone : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"}`}
                  >
                    <span className="sm:hidden">{s.short}</span>
                    <span className="hidden sm:inline">{s.label}</span>
                  </button>
                );
              })}
            </span>
          </li>
        ))}
      </ul>
      <FieldError state={state} name="attendance" />
      <label className="block">
        <span className="label">Topic covered</span>
        <input name="topic" defaultValue={topic} className="input" placeholder="e.g. Building a line-following robot" />
      </label>
      {changedSaved > 0 && (
        <label className="block rounded-lg bg-amber-50 p-3">
          <span className="label text-amber-800">Reason for correcting {changedSaved} saved mark{changedSaved > 1 ? "s" : ""}</span>
          <input name="correctionReason" required className="input" placeholder="e.g. student arrived late, marked absent by mistake" />
          <FieldError state={state} name="correctionReason" />
        </label>
      )}
      <SubmitButton pendingText="Saving…">{rows.some((r) => r.saved) ? "Save changes" : "Save attendance"}</SubmitButton>
      <FormMessage state={state} />
    </ManagedForm>
  );
}
