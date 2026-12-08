import { notFound } from "next/navigation";
import { UUID_RE } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState, ProgressRing, StatCard } from "@/components/ui/stat-card";
import { ATTENDANCE_STATUSES } from "@/lib/academics/constants";
import { fmtTime12 } from "@/lib/academics/service";
import { formatDate } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { myChild } from "@/lib/parent/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Child · STEMHub" };

const BADGE: Record<string, string> = {
  PRESENT: "bg-emerald-50 text-emerald-700",
  ABSENT: "bg-rose-50 text-rose-700",
  LEAVE: "bg-amber-50 text-amber-700",
  RESCHEDULED: "bg-sky-50 text-sky-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

export default async function ChildPage({ params }: PageProps<"/parent/children/[id]">) {
  const user = await requirePortal("parent");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const c = await myChild(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const marked = c.attendance.filter((a) => a.classSession.status === "COMPLETED");
  const present = marked.filter((a) => a.attendance === "PRESENT").length;
  const rate = marked.length ? Math.round((present / marked.length) * 100) : null;
  const hours = c.enrolments.reduce((s, e) => s + e.hours, 0);

  return (
    <>
      <PageHeader eyebrow={`${c.student.studentCode} · ${c.student.branch.branchName}`} title={c.student.fullName} description="Progress, attendance and class reports" />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Classes attended" value={present} hint={`${marked.length} classes held`} icon="attendance" tone="emerald" />
        <StatCard label="Attendance rate" value={rate === null ? "—" : `${rate}%`} hint={rate !== null && rate < 75 ? "Below 75% — regular attendance helps" : "Keep it up!"} icon="timetable" tone={rate !== null && rate < 75 ? "amber" : "cyan"} />
        <StatCard label="Learning hours" value={hours.toFixed(1)} hint="Across all courses" icon="courses" tone="navy" />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="space-y-4">
          {c.enrolments.map((e) => (
            <div key={e.id} className="card p-5 text-center">
              <ProgressRing value={e.pct} size={120} label={`${e.package.course.courseName} progress`} />
              <p className="mt-3 font-semibold text-navy">{e.package.course.courseName}</p>
              <p className="text-sm text-slate-500">{e.package.packageName}</p>
              <p className="mt-2 text-sm text-slate-700">{e.completed} of {e.package.totalSessions} sessions · {Math.max(e.package.totalSessions - e.completed, 0)} to go</p>
              <p className="mt-1 text-xs text-slate-400">{formatDate(e.startDate)} – {formatDate(e.expectedEndDate)}</p>
              {e.batch && <p className="mt-2 text-xs text-slate-500">{e.batch.batchName}{e.batch.instructor ? ` · ${e.batch.instructor.user.fullName}` : ""}</p>}
            </div>
          ))}
          {c.enrolments.length === 0 && <div className="card"><EmptyState icon="courses" title="No course yet" /></div>}
        </section>

        <section className="card xl:col-span-2">
          <h2 className="card-title px-5 pt-5">Class history</h2>
          <ol className="mt-3 divide-y divide-slate-100">
            {c.attendance.map((a) => {
              const status = ATTENDANCE_STATUSES.find((s) => s.id === a.attendance);
              return (
                <li key={a.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-navy">{formatDate(a.classSession.sessionDate)}</span>
                    {a.classSession.startTime && <span className="text-xs text-slate-400">{fmtTime12(a.classSession.startTime)}</span>}
                    <span className="text-sm text-slate-500">Class {a.classSession.sessionNumber} · {a.classSession.batch.batchName}</span>
                    <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[a.attendance]}`}>{status?.label}</span>
                  </div>
                  {(a.report?.topic || a.classSession.topic) && <p className="mt-1 text-sm font-medium text-slate-700">{a.report?.topic ?? a.classSession.topic}</p>}
                  {a.report && (
                    <div className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                      <p>{a.report.description}</p>
                      {a.report.skillsLearned && <p><span className="text-slate-500">Skills:</span> {a.report.skillsLearned}</p>}
                      {a.report.homework && <p><span className="text-slate-500">Homework:</span> {a.report.homework}</p>}
                      {a.report.instructorRemarks && <p className="text-navy"><span className="text-slate-500">Instructor&apos;s note:</span> {a.report.instructorRemarks}</p>}
                    </div>
                  )}
                </li>
              );
            })}
            {c.attendance.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-400">Class history appears here after the first class.</li>}
          </ol>
        </section>
      </div>
    </>
  );
}
