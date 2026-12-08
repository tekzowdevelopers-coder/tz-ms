import Link from "next/link";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { EmptyState, ProgressRing } from "@/components/ui/stat-card";
import { fmtTime12 } from "@/lib/academics/service";
import { formatDate } from "@/lib/dates";
import { formatInr } from "@/lib/money";
import { myChildren, myFees, parentOf } from "@/lib/parent/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Home · STEMHub" };

export default async function ParentDashboard() {
  const user = await requirePortal("parent");
  const [parent, children, fees] = await Promise.all([parentOf(user), myChildren(user), myFees(user)]);
  const due = fees.flatMap((f) => f.enrolments.map((e) => ({ child: f.student.fullName, ...e.schedule.totals, next: e.schedule.rows.find((r) => r.outstanding > 0) })));
  const totalDue = due.reduce((s, d) => s + d.outstanding, 0);
  const overdue = due.reduce((s, d) => s + d.overdue, 0);
  const nextDue = due.map((d) => d.next).filter(Boolean).sort((a, b) => a!.dueDate.getTime() - b!.dueDate.getTime())[0];

  return (
    <>
      <PageHeader eyebrow="Parent portal" title={`Hello, ${(parent?.parentName ?? user.fullName).split(" ")[0]}`} description="Your children's learning at Tekzow STEMHub" />

      {children.length === 0 && (
        <div className="card"><EmptyState icon="children" title="No children linked yet">Please contact your branch office to link your child to this login.</EmptyState></div>
      )}

      {fees.some((f) => !f.hidden) && totalDue > 0 && (
        <Link href="/parent/fees" className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5 text-white shadow-sm transition hover:shadow-md ${overdue > 0 ? "bg-gradient-to-r from-rose-600 to-rose-500" : "bg-gradient-to-r from-navy to-navy-light"}`}>
          <div>
            <p className="text-sm opacity-80">{overdue > 0 ? "Fee payment overdue" : "Upcoming fee"}</p>
            <p className="text-2xl font-semibold tabular-nums">{formatInr(overdue > 0 ? overdue : (nextDue?.outstanding ?? totalDue))}</p>
            {nextDue && overdue === 0 && <p className="text-xs opacity-80">Due on {formatDate(nextDue.dueDate)}</p>}
          </div>
          <span className="rounded-lg bg-white/15 px-3 py-2 text-sm font-medium">View fees &amp; receipts →</span>
        </Link>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {children.map((c) => (
          <section key={c.studentId} className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 bg-gradient-to-br from-navy to-navy-light px-5 py-4 text-white">
              <div>
                <h2 className="text-lg font-semibold">{c.student.fullName}</h2>
                <p className="text-xs text-slate-300">{c.student.studentCode} · {c.student.branch.branchName}{c.student.gradeGroup ? ` · ${c.student.gradeGroup.name}` : ""}</p>
              </div>
              <Link href={`/parent/children/${c.studentId}`} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20">Details</Link>
            </div>
            <div className="divide-y divide-slate-100">
              {c.enrolments.length === 0 && <p className="p-5 text-sm text-slate-500">No course enrolment yet.</p>}
              {c.enrolments.map((e) => (
                <div key={e.id} className="flex items-center gap-5 p-5">
                  <ProgressRing value={e.pct} size={88} label={`${e.package.course.courseName} progress`} />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold text-navy">{e.package.course.courseName}</p>
                    <p className="text-slate-500">{e.package.packageName}</p>
                    <p className="mt-2 text-slate-700"><strong className="tabular-nums">{e.completed}</strong> of {e.package.totalSessions} sessions · <strong className="tabular-nums">{e.hours.toFixed(1)}</strong> hours of learning</p>
                    {e.batch && (
                      <p className="mt-1 text-xs text-slate-500">
                        {e.batch.batchName}{e.batch.instructor ? ` · ${e.batch.instructor.user.fullName}` : ""}
                      </p>
                    )}
                    {e.nextClass && (
                      <p className="mt-2 inline-block rounded-full bg-cyan/15 px-2.5 py-1 text-xs font-medium text-navy">
                        Next class {formatDate(e.nextClass.sessionDate)}{e.nextClass.startTime ? `, ${fmtTime12(e.nextClass.startTime)}` : ""}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {c.student.branch.phone && (
              <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3 text-sm">
                <span className="text-slate-500">Questions? {c.student.branch.branchName}: {c.student.branch.phone}</span>
                <WhatsAppButton compact phone={c.student.branch.phone} label="WhatsApp branch" message={`Hello, I am ${parent?.parentName ?? user.fullName}, parent of ${c.student.fullName} (${c.student.studentCode}).`} />
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
