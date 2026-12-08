import Link from "next/link";
import { SESSION_STATUS_LABELS } from "@/lib/academics/constants";
import { fmtTime12 } from "@/lib/academics/service";
import { formatDate } from "@/lib/dates";

type Item = {
  id: string;
  sessionNumber: number;
  sessionDate: Date;
  startTime: Date | null;
  endTime: Date | null;
  status: keyof typeof SESSION_STATUS_LABELS;
  topic?: string | null;
  branch: { branchCode: string };
  batch: { batchName: string; _count?: { students: number } };
  instructor: { user: { fullName: string } } | null;
  _count?: { attendance: number };
};

/** Compact list of classes with a clear call to action when attendance is pending. */
export function ClassList({ items, sessionBase, showDate, empty }: { items: Item[]; sessionBase: string; showDate?: boolean; empty: string }) {
  if (!items.length) return <p className="px-5 py-8 text-center text-sm text-slate-400">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((s) => {
        const pending = s.status === "SCHEDULED";
        return (
          <li key={s.id}>
            <Link href={`${sessionBase}/${s.id}`} className="flex items-center gap-4 px-5 py-3 hover:bg-slate-50">
              <span className="w-20 shrink-0 text-center">
                <span className="block text-sm font-semibold text-navy">{s.startTime ? fmtTime12(s.startTime) : "—"}</span>
                {showDate && <span className="block text-[11px] text-slate-400">{formatDate(s.sessionDate)}</span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-navy">{s.batch.batchName}</span>
                <span className="block truncate text-xs text-slate-500">
                  Class {s.sessionNumber} · {s.branch.branchCode} · {s.instructor?.user.fullName ?? "No instructor"}
                  {s.batch._count ? ` · ${s.batch._count.students} students` : ""}
                  {s.topic ? ` · ${s.topic}` : ""}
                </span>
              </span>
              {pending ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">Mark attendance</span>
              ) : (
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${s.status === "COMPLETED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {SESSION_STATUS_LABELS[s.status]}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
