import Link from "next/link";
import { fmtTime12, type sessionsBetween } from "@/lib/academics/service";
import { todayIst } from "@/lib/dates";

type Session = Awaited<ReturnType<typeof sessionsBetween>>[number];

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Monday of the week containing `date` (YYYY-MM-DD). */
export function weekStart(date: string) {
  const t = Date.parse(`${date}T00:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  return iso(t - dow * DAY);
}
export const weekEnd = (monday: string) => iso(Date.parse(`${monday}T00:00:00Z`) + 6 * DAY);

const TONE = {
  SCHEDULED: "border-l-cyan bg-cyan/5",
  COMPLETED: "border-l-emerald-500 bg-emerald-50/60",
  CANCELLED: "border-l-slate-300 bg-slate-50 opacity-60",
  RESCHEDULED: "border-l-amber-400 bg-amber-50/60",
} as const;

/** Seven-day grid of classes with previous/next week links. */
export function WeekTimetable({ sessions, monday, basePath, sessionBase, params = {} }: {
  sessions: Session[];
  monday: string;
  basePath: string;
  sessionBase: string;
  params?: Record<string, string | undefined>;
}) {
  const today = todayIst();
  const start = Date.parse(`${monday}T00:00:00Z`);
  const days = Array.from({ length: 7 }, (_, i) => iso(start + i * DAY));
  const href = (m: string) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
    qs.set("week", m);
    return `${basePath}?${qs}`;
  };
  const fmt = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });
  const wd = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", weekday: "short" });

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <Link href={href(iso(start - 7 * DAY))} className="btn-secondary px-3! py-1.5!" aria-label="Previous week">←</Link>
        <div className="text-center">
          <p className="font-semibold text-navy">{fmt.format(new Date(start))} – {fmt.format(new Date(start + 6 * DAY))}</p>
          {weekStart(today) !== monday && <Link href={href(weekStart(today))} className="text-xs text-cyan-dark hover:underline">Back to this week</Link>}
        </div>
        <Link href={href(iso(start + 7 * DAY))} className="btn-secondary px-3! py-1.5!" aria-label="Next week">→</Link>
      </div>
      <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-7 md:divide-x md:divide-y-0">
        {days.map((d) => {
          const list = sessions.filter((s) => s.sessionDate.toISOString().slice(0, 10) === d);
          const isToday = d === today;
          return (
            <div key={d} className={`min-h-36 p-2 ${isToday ? "bg-cyan/5" : ""}`}>
              <p className={`mb-2 px-1 text-xs font-semibold tracking-wide uppercase ${isToday ? "text-cyan-dark" : "text-slate-400"}`}>
                {wd.format(new Date(`${d}T00:00:00Z`))} <span className={isToday ? "rounded-full bg-cyan px-1.5 text-navy" : ""}>{fmt.format(new Date(`${d}T00:00:00Z`))}</span>
              </p>
              <div className="space-y-2">
                {list.map((s) => (
                  <Link key={s.id} href={`${sessionBase}/${s.id}`} className={`block rounded-lg border-l-4 px-2 py-1.5 text-xs transition hover:shadow-sm ${TONE[s.status]}`}>
                    <p className="font-semibold text-navy">{s.startTime ? fmtTime12(s.startTime) : "Time TBA"}</p>
                    <p className="truncate text-slate-700">{s.batch.batchName}</p>
                    <p className="truncate text-slate-500">{s.branch.branchCode} · {s.instructor?.user.fullName ?? "—"}</p>
                    {s.status === "SCHEDULED" && d <= today && <p className="mt-0.5 font-medium text-amber-600">Mark attendance</p>}
                  </Link>
                ))}
                {list.length === 0 && <p className="px-1 text-xs text-slate-300">—</p>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
