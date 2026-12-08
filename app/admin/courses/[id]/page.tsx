import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { NoAccess, UUID_RE } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { formatDate, todayIst } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { canManageCatalogue, coursePrices, getCourse } from "@/lib/courses/service";
import { formatInr, toPaise } from "@/lib/money";
import { branchOptions, gradeGroupOptions } from "@/lib/options";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { createPackageAction, retirePriceAction, setPriceAction, updateCourseAction, updatePackageAction } from "../actions";

export const metadata = { title: "Course · STEMHub" };

export default async function CoursePage({ params }: PageProps<"/admin/courses/[id]">) {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="Courses & pricing" message="You don't have access to course settings." />;
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const course = await getCourse(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const [prices, branches, grades] = await Promise.all([coursePrices(user, id), branchOptions(user, ["BRANCH_ADMIN"]), gradeGroupOptions()]);
  const canEdit = canManageCatalogue(user);
  const today = todayIst();
  const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
  const current = (branchId: string, packageId: string, gradeGroupId: string) =>
    prices.find(
      (p) => p.isActive && p.branchId === branchId && p.packageId === packageId && p.gradeGroupId === gradeGroupId &&
        iso(p.effectiveFrom)! <= today && (!p.effectiveUntil || iso(p.effectiveUntil)! >= today),
    );
  const scheduled = prices.filter((p) => p.isActive && iso(p.effectiveFrom)! > today);
  const activePackages = course.packages.filter((p) => p.isActive);

  return (
    <>
      <PageHeader
        eyebrow="Courses & pricing"
        title={course.courseName}
        description={course.description ?? "Packages, instalment plans and branch fees"}
        actions={!course.isActive && <span className="chip">Inactive</span>}
      />

      <section className="mb-8">
        <h2 className="card-title mb-3">Packages</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {course.packages.map((p) => {
            const months = p.installmentRules.length ? p.installmentRules.map((r) => r.dueMonth) : [1];
            return (
              <div key={p.id} className={`card p-5 ${p.isActive ? "" : "opacity-70"}`}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-semibold text-navy">{p.packageName}</h3>
                  {!p.isActive && <span className="chip">Inactive</span>}
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <Stat label="Months" value={p.durationMonths} />
                  <Stat label="Sessions" value={p.totalSessions} />
                  <Stat label="Mins/session" value={p.sessionDurationMinutes} />
                </dl>
                <p className="mt-3 text-xs text-slate-500">
                  Instalments due in month {months.join(", ")} · {p._count.enrolments} enrolments
                </p>
                {canEdit && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-medium text-cyan-dark">Edit package</summary>
                    <ActionForm action={updatePackageAction.bind(null, id, p.id)} className="mt-3 space-y-3">
                      <PackageFields defaults={{ ...p, dueMonths: months.join(", ") }} />
                      <SubmitButton variant="secondary">Save package</SubmitButton>
                    </ActionForm>
                  </details>
                )}
              </div>
            );
          })}
          {canEdit && (
            <details className="card border-dashed p-5">
              <summary className="cursor-pointer font-medium text-cyan-dark">+ Add a package</summary>
              <ActionForm action={createPackageAction.bind(null, id)} className="mt-4 space-y-3">
                <PackageFields defaults={{ isActive: true, sessionDurationMinutes: 90, dueMonths: "1" }} />
                <SubmitButton>Add package</SubmitButton>
              </ActionForm>
            </details>
          )}
        </div>
      </section>

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 className="card-title">Fees in force today</h2>
          <p className="text-xs text-slate-500">Per branch, package and grade group · {formatDate(new Date(`${today}T00:00:00Z`))}</p>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {branches.map((b) => (
            <div key={b.id} className="card overflow-hidden">
              <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-3 font-medium text-navy">{b.label}</div>
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Package</th>
                      {grades.map((g) => <th key={g.id} className="text-right">{g.label}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activePackages.map((p) => (
                      <tr key={p.id}>
                        <td className="font-medium text-navy">{p.packageName}</td>
                        {grades.map((g) => {
                          const price = current(b.id, p.id, g.id);
                          return (
                            <td key={g.id} className="text-right tabular-nums">
                              {price ? formatInr(toPaise(price.feeAmount)) : <span className="text-xs text-rose-500">Not set</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-6 xl:grid-cols-3">
        {canEdit && (
          <section className="card p-5">
            <h2 className="card-title mb-1">Set a new fee</h2>
            <p className="mb-4 text-xs text-slate-500">The fee applies to enrolments starting on or after the date. The current fee ends the day before.</p>
            <ActionForm action={setPriceAction.bind(null, id)} className="space-y-3">
              <Field label="Branch" name="branchId"><Select name="branchId" options={branches} placeholder="Choose…" required /></Field>
              <Field label="Package" name="packageId">
                <Select name="packageId" options={activePackages.map((p) => ({ id: p.id, label: p.packageName }))} placeholder="Choose…" required />
              </Field>
              <Field label="Grade group" name="gradeGroupId"><Select name="gradeGroupId" options={grades} placeholder="Choose…" required /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Fee (₹)" name="feeAmount"><input name="feeAmount" inputMode="decimal" required className="input" placeholder="24000" /></Field>
                <Field label="Effective from" name="effectiveFrom"><input name="effectiveFrom" type="date" required defaultValue={today} className="input" /></Field>
              </div>
              <SubmitButton>Save fee</SubmitButton>
            </ActionForm>
          </section>
        )}

        <section className={`card ${canEdit ? "xl:col-span-2" : "xl:col-span-3"}`}>
          <h2 className="card-title px-5 pt-5">Fee history</h2>
          {scheduled.length > 0 && (
            <p className="mx-5 mt-2 rounded-lg bg-cyan/10 px-3 py-2 text-xs text-navy">
              {scheduled.length} scheduled change{scheduled.length > 1 ? "s" : ""} will take effect in future.
            </p>
          )}
          <div className="mt-3 max-h-[28rem] overflow-auto">
            <table className="table">
              <thead className="sticky top-0 bg-white">
                <tr>
                  <th>Branch</th>
                  <th>Package</th>
                  <th>Grades</th>
                  <th className="text-right">Fee</th>
                  <th>From</th>
                  <th>Until</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {prices.map((p) => {
                  const future = p.isActive && iso(p.effectiveFrom)! > today;
                  return (
                    <tr key={p.id} className={p.isActive ? "" : "text-slate-400 line-through"}>
                      <td>{p.branch.branchCode}</td>
                      <td>{p.package.packageName}</td>
                      <td>{p.gradeGroup.name}</td>
                      <td className="text-right tabular-nums">{formatInr(toPaise(p.feeAmount))}</td>
                      <td>{formatDate(p.effectiveFrom)}</td>
                      <td>{p.effectiveUntil ? formatDate(p.effectiveUntil) : <span className="text-emerald-600">Open</span>}</td>
                      <td className="text-right">
                        {future && canEdit && (
                          <ActionForm action={retirePriceAction.bind(null, id, p.id)}>
                            <SubmitButton variant="danger" pendingText="Removing…" className="px-2! py-1! text-xs">Remove</SubmitButton>
                          </ActionForm>
                        )}
                        {future && !canEdit && <span className="chip">Scheduled</span>}
                      </td>
                    </tr>
                  );
                })}
                {prices.length === 0 && (
                  <tr><td colSpan={7} className="py-8 text-center text-slate-400">No fees set yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {canEdit && (
        <details className="card mt-8 max-w-2xl p-5">
          <summary className="cursor-pointer text-sm font-medium text-cyan-dark">Edit course details</summary>
          <ActionForm action={updateCourseAction.bind(null, id)} className="mt-4 space-y-4">
            <Field label="Course name" name="courseName"><input name="courseName" required defaultValue={course.courseName} className="input" /></Field>
            <Field label="Description" name="description"><textarea name="description" rows={3} defaultValue={course.description ?? ""} className="input" /></Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="isActive" defaultChecked={course.isActive} className="h-4 w-4 accent-cyan" /> Open for new enrolments
            </label>
            <SubmitButton>Save course</SubmitButton>
          </ActionForm>
        </details>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg bg-slate-50 py-2">
      <dd className="text-lg font-semibold text-navy tabular-nums">{value}</dd>
      <dt className="text-[11px] text-slate-500">{label}</dt>
    </div>
  );
}

function PackageFields({
  defaults,
}: {
  defaults: { packageName?: string; durationMonths?: number; totalSessions?: number; sessionDurationMinutes?: number; dueMonths?: string; isActive?: boolean };
}) {
  return (
    <>
      <Field label="Package name" name="packageName"><input name="packageName" required defaultValue={defaults.packageName} className="input" placeholder="Robotics 6 Months" /></Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Months" name="durationMonths"><input name="durationMonths" type="number" min={1} required defaultValue={defaults.durationMonths} className="input" /></Field>
        <Field label="Sessions" name="totalSessions"><input name="totalSessions" type="number" min={1} required defaultValue={defaults.totalSessions} className="input" /></Field>
        <Field label="Mins" name="sessionDurationMinutes"><input name="sessionDurationMinutes" type="number" min={15} required defaultValue={defaults.sessionDurationMinutes} className="input" /></Field>
      </div>
      <Field label="Instalment due months" name="dueMonths" hint="Comma separated, e.g. 1, 3, 5 — month 1 is the start month">
        <input name="dueMonths" defaultValue={defaults.dueMonths} className="input" />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isActive" defaultChecked={defaults.isActive} className="h-4 w-4 accent-cyan" /> Available for new enrolments
      </label>
    </>
  );
}
