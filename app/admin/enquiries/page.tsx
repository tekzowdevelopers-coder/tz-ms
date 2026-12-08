import Link from "next/link";
import type { LeadStatus } from "@prisma/client";
import { LeadStatusBadge } from "@/components/shared/badges";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { formatDateTime } from "@/lib/dates";
import { LEAD_STATUS_LABELS } from "@/lib/leads/constants";
import { leadStats, listLeads, type LeadView } from "@/lib/leads/service";
import { branchOptions } from "@/lib/options";
import { ADMISSION_MANAGERS, canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Enquiries · STEMHub" };

const VIEWS: { id: LeadView; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "followups", label: "Follow-ups due" },
  { id: "closed", label: "Closed" },
  { id: "all", label: "All" },
];

export default async function EnquiriesPage({ searchParams }: PageProps<"/admin/enquiries">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ADMISSION_MANAGERS))
    return <NoAccess title="Enquiries" message="Enquiries are managed by branch admins." />;

  const sp = await searchParams;
  const view = (VIEWS.find((v) => v.id === firstParam(sp.view))?.id ?? "open") as LeadView;
  const q = firstParam(sp.q)?.trim() || undefined;
  const status = firstParam(sp.status) as LeadStatus | undefined;
  const branches = await branchOptions(user, ADMISSION_MANAGERS);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const validStatus = status && status in LEAD_STATUS_LABELS ? status : undefined;

  const [{ leads, total, page, pageSize }, stats] = await Promise.all([
    listLeads(user, { view, q, status: validStatus, branchId, page: pageFromParam(sp.page) }),
    leadStats(user, branchId),
  ]);
  const now = new Date();
  const params = { view, q, status: validStatus, branch: branchId };
  const tabHref = (v: LeadView) => {
    const qs = new URLSearchParams({ view: v });
    if (branchId) qs.set("branch", branchId);
    return `/admin/enquiries?${qs}`;
  };

  return (
    <>
      <PageHeader
        title="Enquiries"
        description="Track every enquiry from first contact to admission"
        actions={<Link href="/admin/enquiries/new" className="btn-primary">+ New enquiry</Link>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Open enquiries" value={stats.open} />
        <Stat label="Follow-ups due today" value={stats.followUpsDue} highlight={stats.followUpsDue > 0} />
        <Stat label="Converted" value={stats.counts.CONVERTED ?? 0} />
        <Stat
          label="Demo conversion"
          value={stats.conversionRate === null ? "—" : `${stats.conversionRate}%`}
          hint={`${stats.demoConverted} of ${stats.demoLeads} leads with a completed demo`}
        />
      </div>

      <div className="card">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 pt-3">
          {VIEWS.map((v) => (
            <Link
              key={v.id}
              href={tabHref(v.id)}
              className={`-mb-px border-b-2 px-3 pb-2 text-sm font-medium ${
                v.id === view ? "border-cyan text-navy" : "border-transparent text-slate-500 hover:text-navy"
              }`}
            >
              {v.label}
            </Link>
          ))}
        </div>
        <form className="flex flex-wrap gap-3 border-b border-slate-100 p-4" action="/admin/enquiries">
          <input type="hidden" name="view" value={view} />
          <input name="q" defaultValue={q} placeholder="Search name, phone or ENQ number" className="input max-w-xs" aria-label="Search" />
          <select name="status" defaultValue={validStatus ?? ""} className="input max-w-44" aria-label="Status">
            <option value="">Any status</option>
            {Object.entries(LEAD_STATUS_LABELS).map(([k, l]) => (
              <option key={k} value={k}>{l}</option>
            ))}
          </select>
          {branches.length > 1 && (
            <select name="branch" defaultValue={branchId ?? ""} className="input max-w-52" aria-label="Branch">
              <option value="">All branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.label}</option>
              ))}
            </select>
          )}
          <button className="btn-secondary">Filter</button>
        </form>

        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Enquiry</th>
                <th>Student / parent</th>
                <th>Phone</th>
                <th>Branch</th>
                <th>Status</th>
                <th>Next follow-up</th>
                <th>Assigned</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leads.map((l) => {
                const overdue = l.nextFollowUpAt && l.nextFollowUpAt < now && !["CONVERTED", "NOT_INTERESTED", "LOST"].includes(l.status);
                return (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td>
                      <Link href={`/admin/enquiries/${l.id}`} className="link font-mono text-xs">{l.leadNumber}</Link>
                      <div className="text-xs text-slate-400">{formatDateTime(l.createdAt)}</div>
                    </td>
                    <td>
                      <div className="font-medium text-navy">{l.studentName}</div>
                      <div className="text-xs text-slate-500">{l.parentName}{l.gradeGroup ? ` · ${l.gradeGroup.name}` : ""}</div>
                    </td>
                    <td>
                      <div>{l.parentPhone}</div>
                      <WhatsAppButton phone={l.parentPhone} compact />
                    </td>
                    <td>{l.branch.branchName}</td>
                    <td><LeadStatusBadge status={l.status} /></td>
                    <td className={overdue ? "font-medium text-red-600" : ""}>{formatDateTime(l.nextFollowUpAt)}</td>
                    <td>{l.assignee?.fullName ?? "—"}</td>
                  </tr>
                );
              })}
              {leads.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">No enquiries match these filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination basePath="/admin/enquiries" params={params} page={page} pageSize={pageSize} total={total} />
      </div>
    </>
  );
}

function Stat({ label, value, hint, highlight }: { label: string; value: number | string; hint?: string; highlight?: boolean }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-slate-500">{label}</p>
      <p className={`mt-2 text-3xl font-semibold ${highlight ? "text-red-600" : "text-navy"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}
