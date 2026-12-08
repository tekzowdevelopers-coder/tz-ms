import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field } from "@/components/forms/field";
import { NoAccess } from "@/components/shared/no-access";
import { NavIcon } from "@/components/shared/nav-links";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { canManageCatalogue, listCourses } from "@/lib/courses/service";
import { canAccessAny, requirePortal } from "@/lib/permissions";
import { createCourseAction } from "./actions";

export const metadata = { title: "Courses & pricing · STEMHub" };

export default async function CoursesPage() {
  const user = await requirePortal("admin");
  if (!canAccessAny(user, ["BRANCH_ADMIN"])) return <NoAccess title="Courses & pricing" message="You don't have access to course settings." />;
  const courses = await listCourses(user);
  const canEdit = canManageCatalogue(user);

  return (
    <>
      <PageHeader
        eyebrow="Setup"
        title="Courses & pricing"
        description="Packages, instalment plans and branch-wise fees. Prices are dated, so changes never alter existing enrolments."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {courses.map((c) => (
          <Link key={c.id} href={`/admin/courses/${c.id}`} className="card group block p-6 transition hover:-translate-y-0.5 hover:border-cyan/50 hover:shadow-md">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-navy to-navy-light text-cyan">
                <NavIcon name="courses" size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-semibold text-navy group-hover:text-cyan-dark">{c.courseName}</h2>
                  {!c.isActive && <span className="chip">Inactive</span>}
                </div>
                {c.description && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{c.description}</p>}
              </div>
            </div>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {c.packages.map((p) => (
                <li key={p.id} className={`rounded-xl border border-slate-100 bg-slate-50/60 p-3 ${p.isActive ? "" : "opacity-60"}`}>
                  <p className="font-medium text-navy">{p.packageName}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {p.durationMonths} months · {p.totalSessions} sessions · {p.installmentRules.length || 1} instalment{(p.installmentRules.length || 1) > 1 ? "s" : ""}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">{p._count.enrolments} enrolments</p>
                </li>
              ))}
              {c.packages.length === 0 && <li className="text-sm text-slate-400">No packages yet</li>}
            </ul>
          </Link>
        ))}
      </div>
      {courses.length === 0 && (
        <div className="card">
          <EmptyState icon="courses" title="No courses yet">Add the first course to start enrolling students.</EmptyState>
        </div>
      )}

      {canEdit && (
        <section className="card mt-8 max-w-2xl p-6">
          <h2 className="card-title mb-4">Add a course</h2>
          <ActionForm action={createCourseAction} className="space-y-4">
            <Field label="Course name" name="courseName"><input name="courseName" required maxLength={120} className="input" placeholder="e.g. Coding with Python" /></Field>
            <Field label="Description" name="description"><textarea name="description" rows={3} className="input" /></Field>
            <input type="hidden" name="isActive" value="on" />
            <SubmitButton>Create course</SubmitButton>
          </ActionForm>
        </section>
      )}
    </>
  );
}
