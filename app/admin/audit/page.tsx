import Link from "next/link";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { Pagination, pageFromParam } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { AUDIT_VIEWERS, auditEntityHref, listAudit } from "@/lib/audit";
import { formatDateTime, parseIstDateTime } from "@/lib/dates";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";

export const metadata = { title: "Audit log · STEMHub" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const label = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

function tone(action: string) {
  if (/DELETE|VOID|REJECT|REFUND|CANCEL|LOCK|DEACTIVATE|REMOVE/.test(action)) return "bg-rose-50 text-rose-700";
  if (/CREATE|APPROVE|PAYMENT|ENROL|ADD/.test(action)) return "bg-emerald-50 text-emerald-700";
  if (/LOGIN|PASSWORD/.test(action)) return "bg-violet-50 text-violet-700";
  return "bg-cyan/10 text-cyan-dark";
}

type Json = Record<string, unknown> | null;
/** Fields that changed between old and new values (or all new values on create). */
function changes(oldV: Json, newV: Json) {
  const keys = [...new Set([...Object.keys(oldV ?? {}), ...Object.keys(newV ?? {})])];
  return keys
    .map((k) => ({ k, before: oldV?.[k], after: newV?.[k] }))
    .filter((c) => JSON.stringify(c.before) !== JSON.stringify(c.after));
}
const show = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export default async function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, [...AUDIT_VIEWERS])) return <NoAccess title="Audit log" message="Only branch admins can view the audit log." />;
  const sp = await searchParams;
  const branches = await branchOptions(user, [...AUDIT_VIEWERS]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const from = ISO.test(firstParam(sp.from) ?? "") ? firstParam(sp.from) : undefined;
  const to = ISO.test(firstParam(sp.to) ?? "") ? firstParam(sp.to) : undefined;
  const params = { branch: branchId, entity: firstParam(sp.entity) || undefined, action: firstParam(sp.action) || undefined, q: firstParam(sp.q)?.trim() || undefined, from, to };
  const data = await listAudit(user, {
    branchId,
    entityType: params.entity,
    action: params.action,
    q: params.q,
    from: from ? parseIstDateTime(`${from}T00:00`) : undefined,
    to: to ? new Date(parseIstDateTime(`${to}T23:59`).getTime() + 60_000) : undefined,
    page: pageFromParam(sp.page),
  });

  return (
    <>
      <PageHeader eyebrow="Setup" title="Audit log" description="Every important change, who made it and why. Entries cannot be edited or deleted." />
      <form className="card mb-4 flex flex-wrap items-end gap-3 p-4" role="search">
        {branches.length > 1 && (
          <select name="branch" defaultValue={branchId ?? ""} className="input max-w-44" aria-label="Branch">
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
        )}
        <select name="entity" defaultValue={params.entity ?? ""} className="input max-w-44" aria-label="Record type">
          <option value="">All records</option>
          {data.entityTypes.map((t) => <option key={t} value={t}>{label(t)}</option>)}
        </select>
        <select name="action" defaultValue={params.action ?? ""} className="input max-w-44" aria-label="Action">
          <option value="">All actions</option>
          {data.actions.map((a) => <option key={a} value={a}>{label(a)}</option>)}
        </select>
        <input type="date" name="from" defaultValue={from} className="input max-w-40" aria-label="From date" />
        <input type="date" name="to" defaultValue={to} className="input max-w-40" aria-label="To date" />
        <input type="search" name="q" defaultValue={params.q} placeholder="Person or reason" className="input max-w-52" aria-label="Search person or reason" />
        <button className="btn-primary">Filter</button>
        {Object.values(params).some(Boolean) && <Link href="/admin/audit" className="text-sm text-slate-500 hover:text-navy">Clear</Link>}
      </form>

      <section className="card overflow-hidden">
        {data.entries.length === 0 ? (
          <EmptyState icon="audit" title="No entries match these filters" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.entries.map((e) => {
              const diff = changes(e.oldValues as Json, e.newValues as Json);
              const href = auditEntityHref(e.entityType, e.entityId);
              return (
                <li key={e.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <time className="w-36 shrink-0 text-xs tabular-nums text-slate-500" dateTime={e.createdAt.toISOString()}>{formatDateTime(e.createdAt)}</time>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone(e.action)}`}>{label(e.action)}</span>
                    <span className="text-slate-700">
                      {href ? <Link href={href} className="font-medium text-navy hover:underline">{label(e.entityType)}</Link> : <span className="font-medium">{label(e.entityType)}</span>}
                    </span>
                    <span className="text-slate-500">by {e.user?.fullName ?? "System"}</span>
                    {e.branch && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500">{e.branch.branchCode}</span>}
                  </div>
                  {e.reason && <p className="mt-1 pl-0 text-sm text-slate-600 sm:pl-39"><span className="text-slate-400">Reason:</span> {e.reason}</p>}
                  {diff.length > 0 && (
                    <details className="mt-1 sm:pl-39">
                      <summary className="cursor-pointer text-xs text-slate-400 hover:text-slate-600">{diff.length} field{diff.length === 1 ? "" : "s"}</summary>
                      <table className="mt-2 w-full max-w-2xl text-xs">
                        <thead><tr className="text-left text-slate-400"><th className="py-1 pr-3 font-medium">Field</th><th className="py-1 pr-3 font-medium">Before</th><th className="py-1 font-medium">After</th></tr></thead>
                        <tbody>
                          {diff.map((c) => (
                            <tr key={c.k} className="border-t border-slate-100 align-top">
                              <td className="py-1 pr-3 text-slate-500">{c.k}</td>
                              <td className="py-1 pr-3 break-all text-rose-700/80">{show(c.before)}</td>
                              <td className="py-1 break-all text-emerald-700">{show(c.after)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Pagination basePath="/admin/audit" params={params} page={data.page} pageSize={data.pageSize} total={data.total} />
    </>
  );
}
