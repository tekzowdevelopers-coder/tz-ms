import { ClassList } from "@/components/academics/class-list";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { StatCard } from "@/components/ui/stat-card";
import { sessionsBetween, unmarkedSessions } from "@/lib/academics/service";
import { todayIst } from "@/lib/dates";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Attendance · STEMHub" };

export default async function AttendancePage({ searchParams }: PageProps<"/admin/attendance">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="Attendance" message="You don't have access to attendance." />;
  const sp = await searchParams;
  const branches = await branchOptions(user, ["BRANCH_ADMIN"]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const today = todayIst();
  const [todays, unmarked] = await Promise.all([sessionsBetween(user, today, today, { branchId }), unmarkedSessions(user, { branchId })]);
  const done = todays.filter((s) => s.status === "COMPLETED").length;
  const live = todays.filter((s) => s.status !== "CANCELLED");

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Attendance"
        description="Today's classes and any past classes still waiting for attendance"
        actions={
          branches.length > 1 && (
            <form action="/admin/attendance" className="flex gap-2">
              <select name="branch" defaultValue={branchId ?? ""} className="input py-1.5!" aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
              <button className="btn-secondary py-1.5!">Apply</button>
            </form>
          )
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Classes today" value={live.length} icon="timetable" tone="cyan" />
        <StatCard label="Marked today" value={`${done} / ${live.length}`} hint={live.length && done === live.length ? "All done" : "Instructors mark after class"} icon="attendance" tone="emerald" />
        <StatCard label="Overdue for marking" value={unmarked.length} hint={unmarked.length ? "Past classes with no attendance" : "Nothing pending"} icon="reportsNote" tone={unmarked.length ? "amber" : "emerald"} alert={unmarked.length > 0} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card">
          <h2 className="card-title px-5 pt-5">Today</h2>
          <div className="mt-2"><ClassList items={todays} sessionBase="/admin/sessions" empty="No classes today." /></div>
        </section>
        <section className="card">
          <h2 className="card-title px-5 pt-5">Waiting for attendance</h2>
          <div className="mt-2"><ClassList items={unmarked} sessionBase="/admin/sessions" showDate empty="Every past class has attendance." /></div>
        </section>
      </div>
    </>
  );
}
