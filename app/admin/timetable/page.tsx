import { WeekTimetable, weekEnd, weekStart } from "@/components/academics/week-timetable";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { sessionsBetween } from "@/lib/academics/service";
import { todayIst } from "@/lib/dates";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Timetable · STEMHub" };

export default async function TimetablePage({ searchParams }: PageProps<"/admin/timetable">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="Timetable" message="You don't have access to the timetable." />;
  const sp = await searchParams;
  const w = firstParam(sp.week);
  const monday = weekStart(w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : todayIst());
  const branches = await branchOptions(user, ["BRANCH_ADMIN"]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const sessions = await sessionsBetween(user, monday, weekEnd(monday), { branchId });
  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description={`${sessions.filter((s) => s.status !== "CANCELLED").length} classes this week`}
        actions={
          branches.length > 1 && (
            <form action="/admin/timetable" className="flex gap-2">
              <input type="hidden" name="week" value={monday} />
              <select name="branch" defaultValue={branchId ?? ""} className="input py-1.5!" aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
              <button className="btn-secondary py-1.5!">Apply</button>
            </form>
          )
        }
      />
      <WeekTimetable sessions={sessions} monday={monday} basePath="/admin/timetable" sessionBase="/admin/sessions" params={{ branch: branchId }} />
    </>
  );
}
