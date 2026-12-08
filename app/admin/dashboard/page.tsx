import Link from "next/link";
import { TrendChart } from "@/components/charts/charts";
import { NavIcon, type IconName } from "@/components/shared/nav-links";
import { EmptyState, StatCard } from "@/components/ui/stat-card";
import { fmtTime12, sessionsBetween, unmarkedSessions } from "@/lib/academics/service";
import { FINANCE_STAFF } from "@/lib/billing/constants";
import { prisma } from "@/lib/database/prisma";
import { formatDate, istDayBounds, todayIst } from "@/lib/dates";
import { OPEN_LEAD_STATUSES } from "@/lib/leads/constants";
import { leadStats } from "@/lib/leads/service";
import { formatInr } from "@/lib/money";
import { ADMISSION_MANAGERS, branchWhere, canAccessAny, requirePortal } from "@/lib/permissions";
import { financeReport } from "@/lib/reports/service";

export const metadata = { title: "Dashboard · STEMHub" };

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};

export default async function AdminDashboard() {
  const user = await requirePortal("admin");
  const scope = branchWhere(user);
  const today = todayIst();
  const bounds = istDayBounds();
  const admissions = canAccessAny(user, ADMISSION_MANAGERS);
  const finance = canAccessAny(user, FINANCE_STAFF);

  const [activeStudents, openLeads, activeEnrolments, demosToday, leads, classesToday, unmarked, pendingExpenses, money] = await Promise.all([
    prisma.student.count({ where: { ...scope, status: "ACTIVE" } }),
    prisma.lead.count({ where: { ...scope, status: { in: OPEN_LEAD_STATUSES } } }),
    prisma.enrolment.count({ where: { ...scope, status: "ACTIVE" } }),
    prisma.demoSession.count({ where: { ...scope, status: "SCHEDULED", scheduledAt: { gte: bounds.start, lte: bounds.end } } }),
    admissions ? leadStats(user) : null,
    sessionsBetween(user, today, today),
    unmarkedSessions(user),
    finance ? prisma.expense.count({ where: { ...branchWhere(user, FINANCE_STAFF), approvalStatus: "PENDING" } }) : 0,
    finance ? financeReport(user, { from: `${today.slice(0, 8)}01`, to: today }) : null,
  ]);

  const actions: { href: string; label: string; icon: IconName }[] = [
    ...(admissions
      ? [
          { href: "/admin/enquiries/new", label: "New enquiry", icon: "enquiries" as const },
          { href: "/admin/enrolments/new", label: "New enrolment", icon: "enrolments" as const },
        ]
      : []),
    ...(finance ? [{ href: "/admin/payments", label: "Record payment", icon: "payments" as const }] : []),
    { href: "/admin/attendance", label: "Attendance", icon: "attendance" },
    ...(finance ? [{ href: "/admin/reports", label: "Reports", icon: "reports" as const }] : []),
  ];

  return (
    <>
      <section className="relative mb-6 overflow-hidden rounded-2xl bg-navy px-6 py-7 text-white shadow-lg sm:px-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-cyan/25 blur-3xl" />
        <div aria-hidden className="pointer-events-none absolute -bottom-24 right-40 h-48 w-48 rounded-full bg-cyan/10 blur-2xl" />
        <p className="text-sm font-medium text-cyan">{formatDate(new Date(`${today}T00:00:00Z`))}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {greeting()}, {user.fullName.split(" ")[0]}
        </h1>
        <p className="mt-1 max-w-xl text-sm text-white/70">
          {classesToday.length} class{classesToday.length === 1 ? "" : "es"} today
          {unmarked.length > 0 && ` · ${unmarked.length} past class${unmarked.length === 1 ? "" : "es"} waiting for attendance`}
          {leads && leads.followUpsDue > 0 && ` · ${leads.followUpsDue} follow-up${leads.followUpsDue === 1 ? "" : "s"} due`}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {actions.map((a) => (
            <Link key={a.href} href={a.href} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-sm font-medium text-white ring-1 ring-white/15 transition hover:bg-white/20">
              <NavIcon name={a.icon} size={15} />
              {a.label}
            </Link>
          ))}
        </div>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active students" value={activeStudents} icon="students" tone="cyan" href="/admin/students" />
        <StatCard label="Active enrolments" value={activeEnrolments} icon="enrolments" tone="violet" href="/admin/enrolments" />
        <StatCard label="Open enquiries" value={openLeads} icon="enquiries" tone="navy" href={admissions ? "/admin/enquiries" : undefined} hint={leads ? `${leads.followUpsDue} follow-ups due today` : undefined} />
        <StatCard
          label="Demos today"
          value={demosToday}
          icon="demos"
          tone="amber"
          href={admissions ? "/admin/demos?view=upcoming" : undefined}
          hint={leads?.conversionRate != null ? `${leads.conversionRate}% demo conversion` : undefined}
        />
        {money && (
          <>
            <StatCard label="Collected this month" value={formatInr(money.totals.revenue)} icon="payments" tone="emerald" href="/admin/payments" hint={`${money.totals.payments} payments`} />
            <StatCard label="Outstanding fees" value={formatInr(money.totals.outstanding)} icon="receipts" tone="navy" href="/admin/enrolments" />
            <StatCard label="Overdue fees" value={formatInr(money.totals.overdue)} icon="receipts" tone="rose" alert={money.totals.overdue > 0} href="/admin/enrolments" />
            <StatCard label="Expenses awaiting approval" value={pendingExpenses} icon="expenses" tone="amber" alert={pendingExpenses > 0} href="/admin/expenses?status=PENDING" />
          </>
        )}
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        {money ? (
          <section className="card p-5 xl:col-span-3">
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <div>
                <h2 className="card-title">Revenue and expenses</h2>
                <p className="text-xs text-slate-500">Last six months, after refunds</p>
              </div>
              <Link href="/admin/reports" className="text-sm font-medium text-cyan-dark hover:underline">Full report</Link>
            </div>
            <TrendChart
              data={money.trend}
              xKey="month"
              series={[{ key: "revenue", label: "Revenue" }, { key: "expenses", label: "Expenses" }]}
              valueFormat="inr"
            />
          </section>
        ) : null}

        <section className={`card p-5 ${money ? "xl:col-span-2" : "xl:col-span-3"}`}>
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="card-title">Today&apos;s classes</h2>
            <Link href="/admin/timetable" className="text-sm font-medium text-cyan-dark hover:underline">Timetable</Link>
          </div>
          {classesToday.length === 0 ? (
            <EmptyState icon="timetable" title="No classes today" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {classesToday.map((c) => {
                const done = c.status === "COMPLETED";
                const cancelled = c.status === "CANCELLED";
                return (
                  <li key={c.id}>
                    <Link href={`/admin/sessions/${c.id}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition hover:bg-slate-50">
                      <span className="w-16 shrink-0 text-xs font-semibold tabular-nums text-navy">{fmtTime12(c.startTime)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{c.batch.batchName}</span>
                        <span className="block truncate text-xs text-slate-500">
                          {c.batch.course.courseName} · {c.instructor?.user.fullName ?? "No instructor"} · {c.batch._count.students} students
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                          done ? "bg-emerald-50 text-emerald-700" : cancelled ? "bg-slate-100 text-slate-500" : "bg-cyan/10 text-cyan-dark"
                        }`}
                      >
                        {done ? "Marked" : cancelled ? "Cancelled" : "Scheduled"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {!money && (
          <section className="card p-5 xl:col-span-2">
            <h2 className="card-title mb-3">Attendance to mark</h2>
            <UnmarkedList items={unmarked} />
          </section>
        )}
      </div>

      {money && unmarked.length > 0 && (
        <section className="card mt-6 p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="card-title">Attendance to mark</h2>
            <Link href="/admin/attendance" className="text-sm font-medium text-cyan-dark hover:underline">See all</Link>
          </div>
          <UnmarkedList items={unmarked} />
        </section>
      )}
    </>
  );
}

function UnmarkedList({ items }: { items: Awaited<ReturnType<typeof unmarkedSessions>> }) {
  if (items.length === 0) return <EmptyState icon="attendance" title="All caught up">Every past class has attendance marked.</EmptyState>;
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {items.slice(0, 6).map((s) => (
        <li key={s.id}>
          <Link href={`/admin/sessions/${s.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-3 py-2 text-sm transition hover:border-amber-300">
            <span className="min-w-0">
              <span className="block truncate font-medium text-slate-800">{s.batch.batchName}</span>
              <span className="text-xs text-slate-500">{formatDate(s.sessionDate)} · {s.instructor?.user.fullName ?? "No instructor"}</span>
            </span>
            <span className="shrink-0 text-xs font-medium text-amber-700">Mark</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
