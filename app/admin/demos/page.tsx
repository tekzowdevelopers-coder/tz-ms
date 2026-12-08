import Link from "next/link";
import { DemoStatusBadge } from "@/components/shared/badges";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { formatDateTime } from "@/lib/dates";
import { DEMO_OUTCOMES } from "@/lib/leads/constants";
import { listDemos } from "@/lib/leads/service";
import { branchOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Demo classes · STEMHub" };

const VIEWS = [
  { id: "upcoming", label: "Upcoming" },
  { id: "pending", label: "Awaiting outcome" },
  { id: "completed", label: "Completed" },
  { id: "all", label: "All" },
] as const;
type View = (typeof VIEWS)[number]["id"];

export default async function DemosPage({ searchParams }: PageProps<"/admin/demos">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ADMISSION_MANAGERS)) return <NoAccess title="Demo classes" message="Demo classes are managed by branch admins." />;

  const sp = await searchParams;
  const view: View = VIEWS.find((v) => v.id === firstParam(sp.view))?.id ?? "upcoming";
  const branches = await branchOptions(user, ADMISSION_MANAGERS);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const { demos, total, page, pageSize } = await listDemos(user, { view, branchId, page: pageFromParam(sp.page) });
  const tab = (v: View) => `/admin/demos?${new URLSearchParams({ view: v, ...(branchId ? { branch: branchId } : {}) })}`;

  return (
    <>
      <PageHeader title="Demo classes" description="Schedule demos from an enquiry; record the outcome there too" />
      <div className="card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 pt-3">
          <div className="flex gap-2">
            {VIEWS.map((v) => (
              <Link key={v.id} href={tab(v.id)} className={`-mb-px border-b-2 px-3 pb-2 text-sm font-medium ${v.id === view ? "border-cyan text-navy" : "border-transparent text-slate-500 hover:text-navy"}`}>
                {v.label}
              </Link>
            ))}
          </div>
          {branches.length > 1 && (
            <form action="/admin/demos" className="flex gap-2 pb-2">
              <input type="hidden" name="view" value={view} />
              <select name="branch" defaultValue={branchId ?? ""} className="input py-1!" aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
              <button className="btn-secondary py-1!">Filter</button>
            </form>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr><th>When</th><th>Student</th><th>Parent</th><th>Branch</th><th>Instructor</th><th>Status</th><th>Outcome</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {demos.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap">{formatDateTime(d.scheduledAt)}<div className="text-xs text-slate-400">{d.durationMinutes} min</div></td>
                  <td>
                    <Link href={`/admin/enquiries/${d.lead.id}`} className="font-medium text-navy hover:underline">{d.lead.studentName}</Link>
                    <div className="font-mono text-xs text-slate-400">{d.lead.leadNumber}</div>
                  </td>
                  <td>{d.lead.parentName}<div className="text-xs"><WhatsAppButton phone={d.lead.parentPhone} compact label={d.lead.parentPhone} /></div></td>
                  <td>{d.branch.branchName}</td>
                  <td>{d.instructor?.fullName ?? "—"}</td>
                  <td><DemoStatusBadge status={d.status} /></td>
                  <td>{d.outcome ? DEMO_OUTCOMES[d.outcome as keyof typeof DEMO_OUTCOMES] ?? d.outcome : "—"}</td>
                </tr>
              ))}
              {demos.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-slate-400">No demo classes here.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/admin/demos" params={{ view, branch: branchId }} page={page} pageSize={pageSize} total={total} />
      </div>
    </>
  );
}
