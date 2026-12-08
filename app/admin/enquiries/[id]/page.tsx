import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { Field, Select } from "@/components/forms/field";
import { DemoStatusBadge, LeadStatusBadge } from "@/components/shared/badges";
import { UUID_RE } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/portal-shell";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { formatDateTime, toIstInput } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import {
  ACTIVITY_TYPES,
  DEMO_OUTCOMES,
  LEAD_STATUS_LABELS,
  MANUAL_LEAD_STATUSES,
  SYSTEM_ACTIVITY_LABELS,
} from "@/lib/leads/constants";
import { getLead } from "@/lib/leads/service";
import { instructorOptions } from "@/lib/options";
import { requirePortal } from "@/lib/permissions";
import { messages } from "@/lib/whatsapp";
import { addActivityAction, changeStatusAction, demoOutcomeAction, scheduleDemoAction } from "../actions";

export const metadata = { title: "Enquiry · STEMHub" };

export default async function EnquiryPage({ params }: PageProps<"/admin/enquiries/[id]">) {
  const user = await requirePortal("admin");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const lead = await getLead(user, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const instructors = await instructorOptions(lead.branchId);
  const converted = lead.status === "CONVERTED";
  const pendingDemo = lead.demoSessions.find((d) => d.status === "SCHEDULED");
  const activityLabel = (t: string) => ACTIVITY_TYPES[t as keyof typeof ACTIVITY_TYPES] ?? SYSTEM_ACTIVITY_LABELS[t] ?? t;

  return (
    <>
      <PageHeader
        title={lead.studentName}
        description={`${lead.leadNumber} · ${lead.branch.branchName} · received ${formatDateTime(lead.createdAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <WhatsAppButton
              phone={lead.parentPhone}
              message={messages.enquiryFollowUp(lead.parentName, lead.studentName, lead.branch.branchName)}
            />
            {!converted && <Link href={`/admin/enquiries/${id}/edit`} className="btn-secondary">Edit</Link>}
            {converted ? (
              <Link href={`/admin/students/${lead.convertedStudent!.id}`} className="btn-primary">View student</Link>
            ) : (
              <Link href={`/admin/enquiries/${id}/convert`} className="btn-primary">Convert to student</Link>
            )}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-1">
          <section className="card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="card-title">Details</h2>
              <LeadStatusBadge status={lead.status} />
            </div>
            <dl className="space-y-3 text-sm">
              <Item label="Parent">{lead.parentName}</Item>
              <Item label="Phone">{lead.parentPhone}</Item>
              <Item label="Email">{lead.parentEmail ?? "—"}</Item>
              <Item label="School">{lead.schoolName ?? "—"}</Item>
              <Item label="Grade group">{lead.gradeGroup?.name ?? "—"}</Item>
              <Item label="Course">{lead.interestedCourse?.courseName ?? "—"}</Item>
              <Item label="Source">{lead.source ?? "—"}</Item>
              <Item label="Assigned to">{lead.assignee?.fullName ?? "Unassigned"}</Item>
              <Item label="Next follow-up">{formatDateTime(lead.nextFollowUpAt)}</Item>
              {converted && (
                <Item label="Student">
                  <Link href={`/admin/students/${lead.convertedStudent!.id}`} className="link">
                    {lead.convertedStudent!.fullName} ({lead.convertedStudent!.studentCode})
                  </Link>
                </Item>
              )}
            </dl>
            {lead.notes && <p className="mt-4 rounded-md bg-slate-50 p-3 text-sm whitespace-pre-wrap text-slate-600">{lead.notes}</p>}
          </section>

          {!converted && (
            <section className="card p-5">
              <h2 className="card-title mb-4">Change status</h2>
              <ActionForm action={changeStatusAction.bind(null, id)} className="space-y-4">
                <Field label="Status" name="status">
                  <Select
                    name="status"
                    required
                    defaultValue={(MANUAL_LEAD_STATUSES as readonly string[]).includes(lead.status) ? lead.status : ""}
                    placeholder="Choose…"
                    options={MANUAL_LEAD_STATUSES.map((s) => ({ id: s, label: LEAD_STATUS_LABELS[s] }))}
                  />
                </Field>
                <Field label="Follow-up (required for Follow-up)" name="nextFollowUpAt">
                  <input type="datetime-local" name="nextFollowUpAt" defaultValue={toIstInput(lead.nextFollowUpAt)} className="input" />
                </Field>
                <Field label="Reason" name="reason">
                  <input name="reason" className="input" placeholder="Optional" />
                </Field>
                <SubmitButton variant="secondary">Update status</SubmitButton>
              </ActionForm>
            </section>
          )}
        </div>

        <div className="space-y-6 xl:col-span-2">
          <section className="card p-5">
            <h2 className="card-title mb-4">Demo classes</h2>
            {lead.demoSessions.length === 0 && <p className="text-sm text-slate-500">No demo scheduled yet.</p>}
            <ul className="divide-y divide-slate-100">
              {lead.demoSessions.map((d) => (
                <li key={d.id} className="py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-navy">{formatDateTime(d.scheduledAt)}</span>
                    <span className="text-slate-500">{d.durationMinutes} min · {d.instructor?.fullName ?? "No instructor"}</span>
                    <DemoStatusBadge status={d.status} />
                    {d.outcome && <span className="text-slate-600">{DEMO_OUTCOMES[d.outcome as keyof typeof DEMO_OUTCOMES] ?? d.outcome}</span>}
                    {d.status === "SCHEDULED" && (
                      <WhatsAppButton
                        compact
                        label="Send reminder"
                        phone={lead.parentPhone}
                        message={messages.demoReminder(lead.parentName, lead.studentName, formatDateTime(d.scheduledAt), lead.branch.branchName)}
                      />
                    )}
                  </div>
                  {d.feedback && <p className="mt-1 whitespace-pre-wrap text-slate-600">{d.feedback}</p>}
                </li>
              ))}
            </ul>

            {pendingDemo && (
              <div className="mt-4 rounded-lg border border-violet-100 bg-violet-50/40 p-4">
                <h3 className="mb-3 text-sm font-semibold text-navy">Record demo outcome</h3>
                <ActionForm action={demoOutcomeAction.bind(null, id, pendingDemo.id)} className="grid gap-4 sm:grid-cols-2">
                  <Field label="What happened?" name="status">
                    <Select name="status" required placeholder="Choose…" options={[{ id: "COMPLETED", label: "Demo completed" }, { id: "CANCELLED", label: "Cancelled / no-show" }]} />
                  </Field>
                  <Field label="Outcome (if completed)" name="outcome">
                    <Select name="outcome" placeholder="—" options={Object.entries(DEMO_OUTCOMES).map(([k, v]) => ({ id: k, label: v }))} />
                  </Field>
                  <Field label="Follow-up (if following up)" name="nextFollowUpAt">
                    <input type="datetime-local" name="nextFollowUpAt" className="input" />
                  </Field>
                  <Field label="Feedback" name="feedback" className="sm:col-span-2">
                    <textarea name="feedback" rows={2} className="input" placeholder="How did the student do? What did the parent say?" />
                  </Field>
                  <div className="sm:col-span-2"><SubmitButton>Save outcome</SubmitButton></div>
                </ActionForm>
              </div>
            )}

            {!converted && (
              <details className="mt-4" open={!lead.demoSessions.length}>
                <summary className="cursor-pointer text-sm font-medium text-cyan-dark">
                  {pendingDemo ? "Reschedule demo" : "Schedule a demo"}
                </summary>
                <ActionForm action={scheduleDemoAction.bind(null, id)} className="mt-3 grid gap-4 sm:grid-cols-3">
                  <Field label="Date and time (IST)" name="scheduledAt">
                    <input type="datetime-local" name="scheduledAt" required className="input" />
                  </Field>
                  <Field label="Duration (minutes)" name="durationMinutes">
                    <input type="number" name="durationMinutes" min={15} max={480} defaultValue={90} className="input" />
                  </Field>
                  <Field label="Instructor" name="instructorId">
                    <Select name="instructorId" options={instructors} placeholder="Not assigned" />
                  </Field>
                  <div className="sm:col-span-3"><SubmitButton>{pendingDemo ? "Reschedule" : "Schedule demo"}</SubmitButton></div>
                </ActionForm>
              </details>
            )}
          </section>

          <section className="card p-5">
            <h2 className="card-title mb-4">Timeline</h2>
            <ActionForm action={addActivityAction.bind(null, id)} resetOnSuccess className="mb-5 grid gap-4 sm:grid-cols-4">
              <Field label="Type" name="activityType">
                <Select name="activityType" required defaultValue="CALL" options={Object.entries(ACTIVITY_TYPES).map(([k, v]) => ({ id: k, label: v }))} />
              </Field>
              <Field label="What was discussed?" name="description" className="sm:col-span-3">
                <input name="description" required className="input" placeholder="e.g. Parent asked about weekend batches" />
              </Field>
              {!converted && (
                <Field label="Next follow-up (optional)" name="nextFollowUpAt" className="sm:col-span-2">
                  <input type="datetime-local" name="nextFollowUpAt" className="input" />
                </Field>
              )}
              <div className="flex items-end sm:col-span-2"><SubmitButton variant="secondary">Add to timeline</SubmitButton></div>
            </ActionForm>

            <ol className="relative space-y-4 border-l border-slate-200 pl-5">
              {lead.activities.map((a) => (
                <li key={a.id} className="text-sm">
                  <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-cyan" />
                  <div className="flex flex-wrap gap-x-2 text-slate-500">
                    <span className="font-medium text-navy">{activityLabel(a.activityType)}</span>
                    <span>· {formatDateTime(a.activityDate)}</span>
                    {a.creator && <span>· {a.creator.fullName}</span>}
                  </div>
                  {a.description && <p className="mt-0.5 whitespace-pre-wrap text-slate-700">{a.description}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <dt className="text-slate-500">{label}</dt>
      <dd className="col-span-2 text-slate-800">{children}</dd>
    </div>
  );
}
