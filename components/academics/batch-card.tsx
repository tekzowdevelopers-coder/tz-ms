import Link from "next/link";
import { NavIcon } from "@/components/shared/nav-links";
import { WEEKDAYS } from "@/lib/academics/constants";
import { fmtTime12, type listBatches } from "@/lib/academics/service";
import { formatDate } from "@/lib/dates";

type Batch = Awaited<ReturnType<typeof listBatches>>[number];

export function BatchCard({ b, href }: { b: Batch; href: string }) {
  const days = (Array.isArray(b.classDays) ? b.classDays : []) as string[];
  const count = b._count.students;
  const fill = b.capacity ? Math.min(100, (count / b.capacity) * 100) : null;
  const next = b.classSessions[0];
  return (
    <Link href={href} className={`card group block p-5 transition hover:-translate-y-0.5 hover:border-cyan/50 hover:shadow-md ${b.isActive ? "" : "opacity-60"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium tracking-wide text-cyan-dark uppercase">{b.course.courseName} · {b.branch.branchCode}</p>
          <h3 className="mt-1 truncate text-lg font-semibold text-navy group-hover:text-cyan-dark">{b.batchName}</h3>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy/8 text-navy">
          <NavIcon name="batches" size={18} />
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-1">
        {WEEKDAYS.map((w) => (
          <span key={w.id} className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${days.includes(w.id) ? "bg-cyan/15 text-navy" : "bg-slate-50 text-slate-300"}`}>{w.label}</span>
        ))}
        {b.startTime && <span className="ml-1 text-xs text-slate-500">{fmtTime12(b.startTime)}–{fmtTime12(b.endTime)}</span>}
      </div>
      <div className="mt-4 flex items-end justify-between gap-3 text-sm">
        <div className="min-w-0 text-slate-600">
          <p className="truncate">{b.instructor?.user.fullName ?? <span className="text-amber-600">No instructor</span>}</p>
          <p className="text-xs text-slate-400">{next ? `Next class ${formatDate(next.sessionDate)}` : "No upcoming classes"}</p>
        </div>
        <div className="w-28 text-right">
          <p className="font-semibold text-navy tabular-nums">{count}{b.capacity ? <span className="font-normal text-slate-400">/{b.capacity}</span> : null}</p>
          <p className="text-[11px] text-slate-400">students</p>
          {fill !== null && (
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full ${fill >= 100 ? "bg-rose-500" : fill >= 80 ? "bg-amber-400" : "bg-cyan"}`} style={{ width: `${fill}%` }} />
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
