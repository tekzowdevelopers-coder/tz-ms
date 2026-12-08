import Link from "next/link";
import { AttendanceForm } from "@/components/academics/attendance-form";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field } from "@/components/forms/field";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { SESSION_STATUS_LABELS } from "@/lib/academics/constants";
import { fmtTime, fmtTime12, type getSession } from "@/lib/academics/service";
import { formatDate, todayIst } from "@/lib/dates";
import { billingMessages } from "@/lib/whatsapp";
import { markAttendanceAction, saveReportAction, updateSessionAction } from "@/app/admin/batches/actions";

type Session = Awaited<ReturnType<typeof getSession>>;

const STATUS_TONE = {
  SCHEDULED: "bg-sky-50 text-sky-700",
  COMPLETED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-500",
  RESCHEDULED: "bg-amber-50 text-amber-700",
} as const;

/** Class page shared by the admin and instructor portals: attendance, class report and parent updates. */
export function SessionView({ s, batchHref }: { s: Session; batchHref: string }) {
  const date = s.sessionDate.toISOString().slice(0, 10);
  const future = date > todayIst();
  const report = s.attendance.find((a) => a.report)?.report;
  const present = s.roster.filter((r) => r.record?.attendance === "PRESENT");

  return (
    <>
      <PageHeader
        eyebrow={`${s.batch.course.courseName} · ${s.branch.branchName}`}
        title={`${s.batch.batchName} — class ${s.sessionNumber}`}
        description={`${formatDate(s.sessionDate)}${s.startTime ? ` · ${fmtTime12(s.startTime)}–${fmtTime12(s.endTime)}` : ""} · ${s.instructor?.user.fullName ?? s.batch.instructor?.user.fullName ?? "No instructor"}`}
        actions={
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_TONE[s.status]}`}>{SESSION_STATUS_LABELS[s.status]}</span>
            <Link href={batchHref} className="btn-secondary">Batch</Link>
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-5">
        <section className="card p-5 xl:col-span-3">
          <h2 className="card-title mb-4">Attendance</h2>
          {s.roster.length === 0 ? (
            <p className="text-sm text-slate-500">No students were in this batch on {formatDate(s.sessionDate)}.</p>
          ) : (
            <AttendanceForm
              action={markAttendanceAction.bind(null, s.id)}
              topic={s.topic ?? ""}
              disabled={
                !s.canMark ? "Only the batch's instructor or a branch admin can mark attendance."
                : s.status === "CANCELLED" ? "This class was cancelled."
                : future ? "Attendance opens on the class date."
                : undefined
              }
              rows={s.roster.map((r) => ({
                enrolmentId: r.enrolmentId,
                name: r.student.fullName,
                code: r.student.studentCode,
                saved: r.record?.attendance ?? null,
                completed: s.progress.get(r.enrolmentId) ?? 0,
                total: r.enrolment.package.totalSessions,
                correction: r.record?.correctionReason,
              }))}
            />
          )}
        </section>

        <div className="space-y-6 xl:col-span-2">
          <section className="card p-5">
            <h2 className="card-title mb-1">Class report</h2>
            <p className="mb-4 text-xs text-slate-500">Shared with parents of present students in the parent portal.</p>
            {present.length === 0 ? (
              <p className="text-sm text-slate-500">Save attendance first.</p>
            ) : s.canMark ? (
              <ActionForm action={saveReportAction.bind(null, s.id)} className="space-y-3">
                <Field label="Topic" name="topic"><input name="topic" defaultValue={report?.topic ?? s.topic ?? ""} className="input" /></Field>
                <Field label="What was covered" name="description"><textarea name="description" required rows={3} defaultValue={report?.description ?? ""} className="input" /></Field>
                <Field label="Skills learned" name="skillsLearned"><input name="skillsLearned" defaultValue={report?.skillsLearned ?? ""} className="input" placeholder="Sensors, loops, teamwork" /></Field>
                <Field label="Homework" name="homework"><input name="homework" defaultValue={report?.homework ?? ""} className="input" /></Field>
                <details>
                  <summary className="cursor-pointer text-xs font-medium text-cyan-dark">Remarks for individual students</summary>
                  <div className="mt-2 space-y-2">
                    {present.map((r) => (
                      <label key={r.enrolmentId} className="block text-sm">
                        <span className="text-slate-600">{r.student.fullName}</span>
                        <input name={`remark_${r.enrolmentId}`} defaultValue={r.record?.report?.instructorRemarks ?? ""} className="input mt-1" />
                      </label>
                    ))}
                  </div>
                </details>
                <SubmitButton>{report ? "Update report" : "Save report"}</SubmitButton>
              </ActionForm>
            ) : report ? (
              <div className="space-y-2 text-sm text-slate-700"><p>{report.description}</p></div>
            ) : (
              <p className="text-sm text-slate-500">No report yet.</p>
            )}
          </section>

          {present.length > 0 && (
            <section className="card p-5">
              <h2 className="card-title mb-3">Update parents on WhatsApp</h2>
              <ul className="space-y-2">
                {present.map((r) => {
                  const parent = r.student.parents[0]?.parent;
                  return (
                    <li key={r.enrolmentId} className="flex items-center justify-between gap-2 text-sm">
                      <span className="text-slate-700">{r.student.fullName}</span>
                      {parent ? (
                        <WhatsAppButton
                          compact
                          phone={parent.phone}
                          label="Send update"
                          message={billingMessages.classCompleted(parent.parentName, r.student.fullName, s.topic ?? "", s.progress.get(r.enrolmentId) ?? 0, r.enrolment.package.totalSessions)}
                        />
                      ) : <span className="text-xs text-slate-400">No parent</span>}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {s.isAdmin && s.attendance.length === 0 && s.status !== "CANCELLED" && (
            <details className="card p-5">
              <summary className="cursor-pointer text-sm font-medium text-cyan-dark">Reschedule or cancel this class</summary>
              <div className="mt-4 space-y-5">
                <ActionForm action={updateSessionAction.bind(null, s.id)} className="space-y-3">
                  <input type="hidden" name="action" value="RESCHEDULE" />
                  <div className="grid grid-cols-3 gap-2">
                    <Field label="New date" name="sessionDate"><input type="date" name="sessionDate" required defaultValue={date} className="input" /></Field>
                    <Field label="Start" name="startTime"><input type="time" name="startTime" defaultValue={fmtTime(s.startTime)} className="input" /></Field>
                    <Field label="End" name="endTime"><input type="time" name="endTime" defaultValue={fmtTime(s.endTime)} className="input" /></Field>
                  </div>
                  <Field label="Reason" name="reason"><input name="reason" required className="input" /></Field>
                  <SubmitButton variant="secondary">Reschedule</SubmitButton>
                </ActionForm>
                <ActionForm action={updateSessionAction.bind(null, s.id)} className="space-y-3 border-t border-slate-100 pt-4">
                  <input type="hidden" name="action" value="CANCEL" />
                  <Field label="Reason for cancelling" name="reason"><input name="reason" required className="input" placeholder="e.g. public holiday" /></Field>
                  <SubmitButton variant="danger" pendingText="Cancelling…">Cancel class</SubmitButton>
                </ActionForm>
              </div>
            </details>
          )}
        </div>
      </div>
    </>
  );
}
