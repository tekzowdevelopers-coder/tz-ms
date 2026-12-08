import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { EmptyState, ProgressBar } from "@/components/ui/stat-card";
import { instructorStudents } from "@/lib/academics/service";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Student progress · STEMHub" };

export default async function InstructorStudentsPage() {
  const user = await requirePortal("instructor");
  const rows = await instructorStudents(user);
  const batches = [...new Map(rows.map((r) => [r.batch.id, r.batch.batchName])).entries()];
  return (
    <>
      <PageHeader title="Student progress" description="Sessions completed, learning hours and attendance for students in your batches" />
      {rows.length === 0 && <div className="card"><EmptyState icon="students" title="No students yet">Students appear here once they join your batches.</EmptyState></div>}
      <div className="space-y-6">
        {batches.map(([id, name]) => (
          <section key={id} className="card">
            <h2 className="card-title px-5 pt-5">{name}</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th className="w-56">Progress</th>
                    <th className="text-right">Hours</th>
                    <th className="text-right">Attendance</th>
                    <th>Parent</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.filter((r) => r.batch.id === id).map((r) => {
                    const parent = r.student.parents[0]?.parent;
                    return (
                      <tr key={r.id}>
                        <td><span className="font-medium text-navy">{r.student.fullName}</span><div className="text-xs text-slate-500">{r.student.studentCode} · {r.enrolment.package.packageName}</div></td>
                        <td>
                          <ProgressBar value={r.pct} tone={r.pct >= 100 ? "emerald" : "cyan"} label="Progress" />
                          <div className="mt-1 text-xs text-slate-500 tabular-nums">{r.completed} / {r.enrolment.package.totalSessions} sessions</div>
                        </td>
                        <td className="text-right tabular-nums">{r.hours.toFixed(1)}</td>
                        <td className={`text-right tabular-nums ${r.attendanceRate !== null && r.attendanceRate < 75 ? "font-medium text-rose-600" : ""}`}>
                          {r.attendanceRate === null ? "—" : `${r.attendanceRate}%`}
                        </td>
                        <td>{parent ? <>{parent.parentName} <WhatsAppButton compact phone={parent.phone} label="WhatsApp" /></> : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
