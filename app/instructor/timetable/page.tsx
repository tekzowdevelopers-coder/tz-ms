import { WeekTimetable, weekEnd, weekStart } from "@/components/academics/week-timetable";
import { firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { sessionsBetween } from "@/lib/academics/service";
import { todayIst } from "@/lib/dates";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Timetable · STEMHub" };

export default async function InstructorTimetablePage({ searchParams }: PageProps<"/instructor/timetable">) {
  const user = await requirePortal("instructor");
  const w = firstParam((await searchParams).week);
  const monday = weekStart(w && /^\d{4}-\d{2}-\d{2}$/.test(w) ? w : todayIst());
  const sessions = await sessionsBetween(user, monday, weekEnd(monday), { mine: true });
  return (
    <>
      <PageHeader title="My timetable" description={`${sessions.filter((s) => s.status !== "CANCELLED").length} classes this week`} />
      <WeekTimetable sessions={sessions} monday={monday} basePath="/instructor/timetable" sessionBase="/instructor/sessions" />
    </>
  );
}
