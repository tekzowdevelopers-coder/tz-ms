import type { AppRole } from "@prisma/client";
import { Lock } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { NoAccess, firstParam } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { formatDateTime } from "@/lib/dates";
import { branchOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { ROLE_LABELS, grantableRoles, listStaff } from "@/lib/staff/service";
import { REMARK_CATEGORIES, remarksByInstructor, type RemarkCategory } from "@/lib/staff/remarks";
import { addRemarkAction, addRoleAction, createStaffAction, deleteRemarkAction, removeRoleAction, resetPasswordAction, setActiveAction, updateStaffAction } from "./actions";

export const metadata = { title: "Staff & logins · StemHub" };

const ROLE_TONE: Record<AppRole, string> = {
  SUPER_ADMIN: "bg-navy text-white",
  BRANCH_ADMIN: "bg-cyan/15 text-navy",
  ACCOUNTANT: "bg-emerald-50 text-emerald-700",
  INSTRUCTOR: "bg-violet-50 text-violet-700",
  PARENT: "bg-slate-100 text-slate-600",
};

export default async function StaffPage({ searchParams }: PageProps<"/admin/staff">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="Staff & logins" message="Only admins can manage staff logins." />;
  const sp = await searchParams;
  const branches = await branchOptions(user, ["BRANCH_ADMIN"]);
  const branchId = branches.some((b) => b.id === firstParam(sp.branch)) ? firstParam(sp.branch) : undefined;
  const q = firstParam(sp.q)?.trim() || undefined;
  const staff = await listStaff(user, { branchId, q });
  const roles = grantableRoles(user).map((r) => ({ id: r, label: ROLE_LABELS[r] }));
  const remarks = await remarksByInstructor(user, staff.flatMap((s) => (s.instructor && s.id !== user.id ? [s.instructor.id] : [])));
  const categories = Object.entries(REMARK_CATEGORIES).map(([id, c]) => ({ id, label: c.label }));

  return (
    <>
      <PageHeader eyebrow="Setup" title="Staff & logins" description="Who can sign in, their roles at each branch, and password resets" />

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="card xl:col-span-2">
          <form className="flex flex-wrap gap-3 border-b border-slate-100 p-4" action="/admin/staff">
            <input name="q" defaultValue={q} placeholder="Name, email or phone" className="input max-w-xs" aria-label="Search" />
            {branches.length > 1 && (
              <select name="branch" defaultValue={branchId ?? ""} className="input max-w-52" aria-label="Branch">
                <option value="">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
              </select>
            )}
            <button className="btn-secondary">Filter</button>
          </form>
          <ul className="divide-y divide-slate-100">
            {staff.map((s) => {
              const self = s.id === user.id;
              const locked = s.lockedUntil && s.lockedUntil > new Date();
              return (
                <li key={s.id} className={`px-5 py-4 ${s.isActive ? "" : "bg-slate-50/70"}`}>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold ${s.isActive ? "bg-navy text-cyan" : "bg-slate-200 text-slate-500"}`}>
                      {s.fullName.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase()}
                    </span>
                    <span className="min-w-48 flex-1">
                      <span className="font-medium text-navy">{s.fullName}</span>
                      {self && <span className="ml-2 text-xs text-slate-400">(you)</span>}
                      {!s.isActive && <span className="chip ml-2">Deactivated</span>}
                      {locked && <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-xs text-rose-700">Locked</span>}
                      {s.mustChangePassword && s.isActive && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-700">Temporary password</span>}
                      <span className="block text-xs text-slate-500">{[s.email, s.phone].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {s.branchRoles.map((r) => (
                        <span key={r.id} className={`rounded-full px-2 py-0.5 text-xs font-medium ${ROLE_TONE[r.role]}`}>
                          {ROLE_LABELS[r.role]}{r.role !== "SUPER_ADMIN" ? ` · ${r.branch.branchCode}` : ""}
                        </span>
                      ))}
                    </span>
                  </div>
                  <p className="mt-1 pl-13 text-xs text-slate-400">
                    {s.instructor ? `Instructor ${s.instructor.employeeCode} · ` : ""}Last sign-in {s.lastLoginAt ? formatDateTime(s.lastLoginAt) : "never"}
                  </p>
                  {!self && s.instructor && (
                    <TrainerRemarks
                      instructorId={s.instructor.id}
                      remarks={remarks.get(s.instructor.id) ?? []}
                      categories={categories}
                      currentUserId={user.id}
                      isSuperAdmin={user.isSuperAdmin}
                    />
                  )}
                  {!self && (
                    <details className="mt-2 pl-13">
                      <summary className="cursor-pointer text-xs font-medium text-cyan-dark">Manage</summary>
                      <div className="mt-3 grid gap-5 lg:grid-cols-2">
                        <div className="space-y-4">
                          <ActionForm action={updateStaffAction.bind(null, s.id)} className="space-y-2">
                            <Field label="Name" name="fullName"><input name="fullName" required defaultValue={s.fullName} className="input" /></Field>
                            <Field label="Phone" name="phone"><input name="phone" defaultValue={s.phone ?? ""} className="input" /></Field>
                            <SubmitButton variant="secondary">Save</SubmitButton>
                          </ActionForm>
                          <div className="flex flex-wrap gap-2">
                            <ActionForm action={resetPasswordAction.bind(null, s.id)}>
                              <SubmitButton variant="secondary" pendingText="Resetting…">Reset password</SubmitButton>
                            </ActionForm>
                            <ActionForm action={setActiveAction.bind(null, s.id, !s.isActive)}>
                              <SubmitButton variant={s.isActive ? "danger" : "secondary"} pendingText="Saving…">{s.isActive ? "Deactivate" : "Re-activate"}</SubmitButton>
                            </ActionForm>
                          </div>
                        </div>
                        <div className="space-y-3">
                          <p className="text-sm font-medium text-navy">Roles</p>
                          <ul className="space-y-1">
                            {s.branchRoles.map((r) => (
                              <li key={r.id} className="flex items-center justify-between gap-2 text-sm">
                                <span>{ROLE_LABELS[r.role]} · {r.branch.branchName}</span>
                                {s.branchRoles.length > 1 && (
                                  <ActionForm action={removeRoleAction.bind(null, s.id, r.id)}>
                                    <SubmitButton variant="danger" pendingText="…" className="px-2! py-0.5! text-xs">Remove</SubmitButton>
                                  </ActionForm>
                                )}
                              </li>
                            ))}
                          </ul>
                          <ActionForm action={addRoleAction.bind(null, s.id)} className="grid grid-cols-2 gap-2">
                            <Select name="role" options={roles} required />
                            <Select name="branchId" options={branches} required />
                            <div className="col-span-2"><SubmitButton variant="secondary">Add role</SubmitButton></div>
                          </ActionForm>
                        </div>
                      </div>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
          {staff.length === 0 && <EmptyState icon="staff" title="No staff found" />}
        </section>

        <aside>
          <section className="card sticky top-24 p-5">
            <h2 className="card-title mb-1">Add a staff login</h2>
            <p className="mb-4 text-xs text-slate-500">A temporary password is shown once after saving. They must change it at first sign-in.</p>
            <ActionForm action={createStaffAction} className="space-y-3">
              <Field label="Full name" name="fullName"><input name="fullName" required className="input" /></Field>
              <Field label="Email (sign-in ID)" name="email"><input name="email" type="email" required className="input" /></Field>
              <Field label="Phone" name="phone"><input name="phone" className="input" /></Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Role" name="role"><Select name="role" options={roles} defaultValue="INSTRUCTOR" required /></Field>
                <Field label="Branch" name="branchId"><Select name="branchId" options={branches} required /></Field>
              </div>
              <SubmitButton>Create login</SubmitButton>
            </ActionForm>
          </section>
        </aside>
      </div>
    </>
  );
}

type Remark = { id: string; category: string; remark: string; createdAt: Date; authorId: string; author: { fullName: string } };

/** Admin-only notes about a trainer. The instructor and parent portals never load these. */
function TrainerRemarks({ instructorId, remarks, categories, currentUserId, isSuperAdmin }: {
  instructorId: string;
  remarks: Remark[];
  categories: { id: string; label: string }[];
  currentUserId: string;
  isSuperAdmin: boolean;
}) {
  const concerns = remarks.filter((r) => r.category === "CONCERN").length;
  return (
    <details className="mt-2 pl-13">
      <summary className="cursor-pointer text-xs font-medium text-cyan-dark">
        Trainer remarks{remarks.length > 0 && ` · ${remarks.length}`}
        {concerns > 0 && <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">{concerns} concern{concerns > 1 ? "s" : ""}</span>}
        <span className="ml-2 inline-flex items-center gap-1 text-slate-400"><Lock size={11} /> admins only</span>
      </summary>
      <div className="mt-3 space-y-3 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
        {remarks.length === 0 && <p className="text-xs text-slate-500">No remarks yet.</p>}
        <ul className="space-y-2">
          {remarks.map((r) => (
            <li key={r.id} className="rounded-lg border border-slate-100 bg-white p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`rounded-full px-2 py-0.5 font-medium ${REMARK_CATEGORIES[r.category as RemarkCategory]?.tone ?? "bg-slate-100 text-slate-700"}`}>
                  {REMARK_CATEGORIES[r.category as RemarkCategory]?.label ?? r.category}
                </span>
                <span className="text-slate-500">{r.author.fullName} · {formatDateTime(r.createdAt)}</span>
                {(isSuperAdmin || r.authorId === currentUserId) && (
                  <ActionForm action={deleteRemarkAction.bind(null, r.id)} className="ml-auto">
                    <SubmitButton variant="danger" pendingText="…" className="px-2! py-0.5! text-xs">Delete</SubmitButton>
                  </ActionForm>
                )}
              </div>
              <p className="mt-1.5 text-sm whitespace-pre-line text-slate-700">{r.remark}</p>
            </li>
          ))}
        </ul>
        <ActionForm action={addRemarkAction.bind(null, instructorId)} className="space-y-2">
          <div className="grid gap-2 sm:grid-cols-[12rem_1fr]">
            <Select name="category" options={categories} defaultValue="GENERAL" required />
            <textarea name="remark" required maxLength={2000} rows={2} placeholder="Add a remark about this trainer (not visible to them)" className="input" />
          </div>
          <SubmitButton variant="secondary">Add remark</SubmitButton>
        </ActionForm>
      </div>
    </details>
  );
}
