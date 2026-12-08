import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { fmtTime12 } from "@/lib/academics/service";
import { formatDate } from "@/lib/dates";
import { myTimetable } from "@/lib/parent/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Timetable · STEMHub" };

export default async function ParentTimetablePage() {
  const user = await requirePortal("parent");
  const sessions = await myTimetable(user, 21);
  const days = [...new Set(sessions.map((s) => s.sessionDate.toISOString().slice(0, 10)))];
  return (
    <>
      <PageHeader title="Timetable" description="Classes for the next three weeks" />
      {sessions.length === 0 && <div className="card"><EmptyState icon="timetable" title="No upcoming classes">Classes appear here once your child joins a batch.</EmptyState></div>}
      <div className="space-y-4">
        {days.map((d) => (
          <section key={d} className="card">
            <h2 className="card-title px-5 pt-4">{formatDate(new Date(`${d}T00:00:00Z`))}</h2>
            <ul className="mt-2 divide-y divide-slate-100">
              {sessions.filter((s) => s.sessionDate.toISOString().slice(0, 10) === d).map((s) => (
                <li key={s.id} className={`flex flex-wrap items-center gap-4 px-5 py-3 ${s.status === "CANCELLED" ? "opacity-60" : ""}`}>
                  <span className="w-24 font-semibold text-navy">{s.startTime ? fmtTime12(s.startTime) : "—"}</span>
                  <span className="flex-1 text-sm">
                    <span className="font-medium text-navy">{s.children.join(", ")}</span>
                    <span className="block text-slate-500">{s.batch.course.courseName} · {s.batch.batchName} · {s.branch.branchName}{s.instructor ? ` · ${s.instructor.user.fullName}` : ""}</span>
                  </span>
                  {s.status === "CANCELLED" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Cancelled</span>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
