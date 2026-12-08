import Link from "next/link";
import { BatchFields } from "@/components/academics/batch-fields";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { ProgressBar, StatCard } from "@/components/ui/stat-card";
import { SESSION_STATUS_LABELS, WEEKDAYS } from "@/lib/academics/constants";
import { fmtTime, fmtTime12, type eligibleEnrolments, type getBatch } from "@/lib/academics/service";
import { formatDate, todayIst } from "@/lib/dates";
import {
  addSessionAction, addToBatchAction, generateSessionsAction, removeFromBatchAction, updateBatchAction,
} from "@/app/admin/batches/actions";

type Batch = Awaited<ReturnType<typeof getBatch>>;
type Opt = { id: string; label: string };

const DOT = { SCHEDULED: "bg-sky-400", COMPLETED: "bg-emerald-500", CANCELLED: "bg-slate-300", RESCHEDULED: "bg-amber-400" } as const;

/** Batch page shared by admins (full control) and instructors (read-only roster, class links). */
export function BatchDetail({
  b,
  sessionBase,
  admin,
}: {
  b: Batch;
  sessionBase: string;
  admin?: { eligible: Awaited<ReturnType<typeof eligibleEnrolments>>; courses: Opt[]; instructors: Opt[]; grades: Opt[] };
}) {
  const today = todayIst();
  const active = b.students.filter((s) => !s.leftAt);
  const past = b.students.filter((s) => s.leftAt);
  const held = b.classSessions.filter((s) => s.status === "COMPLETED").length;
  const upcoming = b.classSessions.filter((s) => s.status === "SCHEDULED" && s.sessionDate.toISOString().slice(0, 10) >= today);
  const overdue = b.classSessions.filter((s) => s.status === "SCHEDULED" && s.sessionDate.toISOString().slice(0, 10) < today);
  const days = (Array.isArray(b.classDays) ? b.classDays : []) as string[];
  const lastDate = b.classSessions.at(-1)?.sessionDate.toISOString().slice(0, 10);
  const nextFrom = lastDate && lastDate >= today ? new Date(Date.parse(`${lastDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : today;

  return (
    <>
      <PageHeader
        eyebrow={`${b.course.courseName} · ${b.branch.branchName}`}
        title={b.batchName}
        description={`${days.map((d) => WEEKDAYS.find((w) => w.id === d)?.label).join(", ") || "No class days set"}${b.startTime ? ` · ${fmtTime12(b.startTime)}–${fmtTime12(b.endTime)}` : ""} · ${b.instructor?.user.fullName ?? "No instructor"}`}
        actions={!b.isActive && <span className="chip">Finished</span>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Students" value={`${active.length}${b.capacity ? ` / ${b.capacity}` : ""}`} hint={b.capacity && active.length >= b.capacity ? "Batch is full" : "Currently enrolled"} icon="students" tone="navy" />
        <StatCard label="Classes held" value={held} hint={`${b.classSessions.length} scheduled in total`} icon="attendance" tone="emerald" />
        <StatCard label="Upcoming" value={upcoming.length} hint={upcoming[0] ? `Next ${formatDate(upcoming[0].sessionDate)}` : "Schedule more classes"} icon="timetable" tone="cyan" />
        <StatCard label="Attendance not marked" value={overdue.length} hint={overdue.length ? "Past classes need marking" : "All caught up"} icon="reportsNote" tone={overdue.length ? "amber" : "emerald"} alert={overdue.length > 0} />
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <section className="card xl:col-span-3">
          <h2 className="card-title px-5 pt-5">Students</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {active.map((s) => {
              const p = b.progress.get(s.enrolmentId);
              const parent = s.student.parents[0]?.parent;
              return (
                <li key={s.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="min-w-44 flex-1">
                      {admin ? (
                        <Link href={`/admin/students/${s.student.id}`} className="font-medium text-navy hover:underline">{s.student.fullName}</Link>
                      ) : (
                        <span className="font-medium text-navy">{s.student.fullName}</span>
                      )}
                      <span className="block text-xs text-slate-500">{s.student.studentCode} · {s.enrolment.package.packageName} · joined {formatDate(s.joinedAt)}</span>
                    </span>
                    <span className="w-40">
                      <ProgressBar value={p?.pct ?? 0} label="Course progress" />
                      <span className="text-xs text-slate-500 tabular-nums">{p?.completed ?? 0} / {s.enrolment.package.totalSessions} sessions</span>
                    </span>
                    {parent && <WhatsAppButton compact phone={parent.phone} label="WhatsApp parent" />}
                  </div>
                  {admin && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-slate-400 hover:text-rose-600">Remove from batch</summary>
                      <ActionForm action={removeFromBatchAction.bind(null, b.id, s.id)} className="mt-2 flex max-w-md items-end gap-2">
                        <Field label="Reason" name="reason" className="flex-1"><input name="reason" required className="input" /></Field>
                        <SubmitButton variant="danger" pendingText="Removing…">Remove</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </li>
              );
            })}
            {active.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">No students in this batch yet.</li>}
          </ul>
          {past.length > 0 && (
            <details className="border-t border-slate-100 px-5 py-3">
              <summary className="cursor-pointer text-xs font-medium text-slate-500">Former students ({past.length})</summary>
              <ul className="mt-2 space-y-1 text-sm text-slate-500">
                {past.map((s) => <li key={s.id}>{s.student.fullName} · {formatDate(s.joinedAt)} – {formatDate(s.leftAt)}</li>)}
              </ul>
            </details>
          )}
          {admin && b.isActive && (
            <div className="border-t border-slate-100 p-5">
              <h3 className="mb-2 text-sm font-semibold text-navy">Add a student</h3>
              {admin.eligible.length ? (
                <ActionForm action={addToBatchAction.bind(null, b.id)} className="grid gap-3 sm:grid-cols-5">
                  <Field label="Enrolled student" name="enrolmentId" className="sm:col-span-3">
                    <Select
                      name="enrolmentId"
                      required
                      placeholder="Choose…"
                      options={admin.eligible.map((e) => ({
                        id: e.id,
                        label: `${e.student.fullName} · ${e.package.packageName}${e.batchLinks.length ? ` (moves from ${e.batchLinks.map((l) => l.batch.batchName).join(", ")})` : ""}`,
                      }))}
                    />
                  </Field>
                  <Field label="Joined on" name="joinedAt" className="sm:col-span-2"><input type="date" name="joinedAt" defaultValue={today} max={today} className="input" /></Field>
                  <Field label="Note" name="reason" className="sm:col-span-5"><input name="reason" className="input" placeholder="Optional" /></Field>
                  <div className="sm:col-span-5"><SubmitButton>Add to batch</SubmitButton></div>
                </ActionForm>
              ) : (
                <p className="text-sm text-slate-500">No other active {b.course.courseName} enrolments at {b.branch.branchName}. Enrol students first.</p>
              )}
            </div>
          )}
        </section>

        <section className="card xl:col-span-2">
          <h2 className="card-title px-5 pt-5">Classes</h2>
          <ol className="mt-3 max-h-[32rem] divide-y divide-slate-100 overflow-y-auto">
            {b.classSessions.map((s) => {
              const date = s.sessionDate.toISOString().slice(0, 10);
              const needsMarking = s.status === "SCHEDULED" && date <= today;
              return (
                <li key={s.id}>
                  <Link href={`${sessionBase}/${s.id}`} className={`flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50 ${date === today ? "bg-cyan/5" : ""}`}>
                    <span className="w-8 text-right text-xs font-semibold text-slate-400 tabular-nums">{s.sessionNumber}</span>
                    <span className={`h-2 w-2 rounded-full ${DOT[s.status]}`} aria-hidden />
                    <span className="flex-1 text-sm">
                      <span className={s.status === "CANCELLED" ? "text-slate-400 line-through" : "text-slate-700"}>{formatDate(s.sessionDate)}</span>
                      {s.topic && <span className="block truncate text-xs text-slate-500">{s.topic}</span>}
                    </span>
                    <span className={`text-xs ${needsMarking ? "font-medium text-amber-600" : "text-slate-400"}`}>
                      {needsMarking ? "Mark attendance" : s.status === "COMPLETED" ? `${s._count.attendance} present` : SESSION_STATUS_LABELS[s.status]}
                    </span>
                  </Link>
                </li>
              );
            })}
            {b.classSessions.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">No classes scheduled.</li>}
          </ol>
          {admin && b.isActive && (
            <div className="space-y-4 border-t border-slate-100 p-5">
              <ActionForm action={generateSessionsAction.bind(null, b.id)} className="grid grid-cols-5 items-end gap-2">
                <Field label="Schedule from" name="from" className="col-span-2"><input type="date" name="from" required defaultValue={nextFrom} className="input" /></Field>
                <Field label="Classes" name="count"><input type="number" name="count" min={1} max={120} defaultValue={8} className="input" /></Field>
                <div className="col-span-2"><SubmitButton className="w-full justify-center">Schedule</SubmitButton></div>
              </ActionForm>
              <details>
                <summary className="cursor-pointer text-xs font-medium text-cyan-dark">Add a one-off class</summary>
                <ActionForm action={addSessionAction.bind(null, b.id)} className="mt-3 grid grid-cols-3 gap-2">
                  <Field label="Date" name="sessionDate"><input type="date" name="sessionDate" required className="input" /></Field>
                  <Field label="Start" name="startTime"><input type="time" name="startTime" defaultValue={fmtTime(b.startTime)} className="input" /></Field>
                  <Field label="End" name="endTime"><input type="time" name="endTime" defaultValue={fmtTime(b.endTime)} className="input" /></Field>
                  <Field label="Topic" name="topic" className="col-span-3"><input name="topic" className="input" /></Field>
                  <div className="col-span-3"><SubmitButton variant="secondary">Add class</SubmitButton></div>
                </ActionForm>
              </details>
            </div>
          )}
        </section>
      </div>

      {admin && (
        <details className="card mt-6 p-5">
          <summary className="cursor-pointer text-sm font-medium text-cyan-dark">Edit batch settings</summary>
          <ActionForm action={updateBatchAction.bind(null, b.id)} className="mt-4 max-w-3xl space-y-5">
            <BatchFields
              lockBranch
              branches={[]}
              courses={admin.courses}
              instructors={admin.instructors}
              grades={admin.grades}
              d={{
                branchId: b.branchId, courseId: b.courseId, batchName: b.batchName, instructorId: b.instructorId, gradeGroupId: b.gradeGroupId,
                startDate: b.startDate.toISOString().slice(0, 10), endDate: b.endDate?.toISOString().slice(0, 10), capacity: b.capacity,
                classDays: days, startTime: fmtTime(b.startTime), endTime: fmtTime(b.endTime), isActive: b.isActive,
              }}
            />
            <p className="text-xs text-slate-500">Changing the instructor also reassigns upcoming classes.</p>
            <SubmitButton>Save batch</SubmitButton>
          </ActionForm>
        </details>
      )}
    </>
  );
}
