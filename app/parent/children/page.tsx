import Link from "next/link";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState, ProgressBar } from "@/components/ui/stat-card";
import { myChildren } from "@/lib/parent/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "My children · STEMHub" };

export default async function ChildrenPage() {
  const user = await requirePortal("parent");
  const children = await myChildren(user);
  return (
    <>
      <PageHeader title="My children" description="Courses, progress and class history" />
      {children.length === 0 && <div className="card"><EmptyState icon="children" title="No children linked yet">Please contact your branch office.</EmptyState></div>}
      <div className="grid gap-4 md:grid-cols-2">
        {children.map((c) => (
          <Link key={c.studentId} href={`/parent/children/${c.studentId}`} className="card block p-5 transition hover:-translate-y-0.5 hover:border-cyan/50 hover:shadow-md">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-navy text-lg font-semibold text-cyan">{c.student.fullName[0]}</span>
              <div>
                <p className="text-lg font-semibold text-navy">{c.student.fullName}</p>
                <p className="text-xs text-slate-500">{c.student.studentCode} · {c.student.branch.branchName} · {c.relationship}</p>
              </div>
            </div>
            <div className="mt-4 space-y-3">
              {c.enrolments.map((e) => (
                <div key={e.id}>
                  <div className="mb-1 flex justify-between text-sm"><span className="text-slate-700">{e.package.course.courseName}</span><span className="text-slate-500 tabular-nums">{e.completed}/{e.package.totalSessions}</span></div>
                  <ProgressBar value={e.pct} tone={e.pct >= 100 ? "emerald" : "cyan"} label={`${e.package.course.courseName} progress`} />
                </div>
              ))}
              {c.enrolments.length === 0 && <p className="text-sm text-slate-500">No course enrolment yet.</p>}
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
