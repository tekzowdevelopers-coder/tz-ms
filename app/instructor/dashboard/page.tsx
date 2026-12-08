import Link from "next/link";
import { ClassList } from "@/components/academics/class-list";
import { weekEnd, weekStart } from "@/components/academics/week-timetable";
import { PageHeader } from "@/components/shared/portal-shell";
import { StatCard } from "@/components/ui/stat-card";
import { instructorOf, listBatches, sessionsBetween, unmarkedSessions } from "@/lib/academics/service";
import { formatDate, todayIst } from "@/lib/dates";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Today · STEMHub" };

export default async function InstructorDashboard() {
  const user = await requirePortal("instructor");
  const today = todayIst();
  const monday = weekStart(today);
  const [ins, todays, week, unmarked, batches] = await Promise.all([
    instructorOf(user),
    sessionsBetween(user, today, today, { mine: true }),
    sessionsBetween(user, monday, weekEnd(monday), { mine: true }),
    unmarkedSessions(user, { mine: true }),
    listBatches(user, { mine: true }),
  ]);
  const students = batches.reduce((s, b) => s + b._count.students, 0);
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  return (
    <>
      <PageHeader
        eyebrow={formatDate(new Date(`${today}T00:00:00Z`))}
        title={`${greeting}, ${user.fullName.split(" ")[0]}`}
        description={ins ? `Employee code ${ins.employeeCode}` : "Your instructor profile is not set up yet — ask your branch admin."}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Classes today" value={todays.filter((s) => s.status !== "CANCELLED").length} icon="timetable" tone="cyan" />
        <StatCard label="This week" value={week.filter((s) => s.status !== "CANCELLED").length} hint="classes" icon="dashboard" tone="navy" href="/instructor/timetable" />
        <StatCard label="My students" value={students} hint={`${batches.length} batch${batches.length === 1 ? "" : "es"}`} icon="students" tone="emerald" href="/instructor/students" />
        <StatCard label="Attendance pending" value={unmarked.length} hint={unmarked.length ? "Past classes to mark" : "All caught up"} icon="attendance" tone={unmarked.length ? "amber" : "emerald"} alert={unmarked.length > 0} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card">
          <div className="flex items-center justify-between px-5 pt-5">
            <h2 className="card-title">Today&apos;s classes</h2>
            <Link href="/instructor/timetable" className="text-sm text-cyan-dark hover:underline">Full week →</Link>
          </div>
          <div className="mt-2"><ClassList items={todays} sessionBase="/instructor/sessions" empty="No classes today. Enjoy the break!" /></div>
        </section>
        <section className="card">
          <h2 className="card-title px-5 pt-5">Still to mark</h2>
          <div className="mt-2"><ClassList items={unmarked} sessionBase="/instructor/sessions" showDate empty="Every past class has attendance." /></div>
        </section>
      </div>
    </>
  );
}
