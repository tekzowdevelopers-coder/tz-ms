"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import { convertLead } from "@/lib/leads/convert";
import { addActivity, changeLeadStatus, createLead, recordDemoOutcome, scheduleDemo, updateLead } from "@/lib/leads/service";
import { requireUser } from "@/lib/permissions";

export async function createLeadAction(_s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = "";
  const state = await runAction(async () => {
    id = (await createLead(user, formToObject(fd))).id;
  });
  if (!state?.ok) return state;
  revalidatePath("/admin/enquiries");
  redirect(`/admin/enquiries/${id}`);
}

export async function updateLeadAction(leadId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await runAction(() => updateLead(user, leadId, formToObject(fd)).then(() => undefined));
  if (!state?.ok) return state;
  revalidatePath("/admin/enquiries");
  redirect(`/admin/enquiries/${leadId}`);
}

export async function addActivityAction(leadId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await runAction(async () => {
    await addActivity(user, leadId, formToObject(fd));
    return { ok: true, message: "Added to the timeline" };
  });
  revalidatePath(`/admin/enquiries/${leadId}`);
  return state;
}

export async function changeStatusAction(leadId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await runAction(async () => {
    await changeLeadStatus(user, leadId, formToObject(fd));
    return { ok: true, message: "Status updated" };
  });
  revalidatePath(`/admin/enquiries/${leadId}`);
  return state;
}

export async function scheduleDemoAction(leadId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await runAction(async () => {
    await scheduleDemo(user, leadId, formToObject(fd));
    return { ok: true, message: "Demo scheduled" };
  });
  revalidatePath(`/admin/enquiries/${leadId}`);
  revalidatePath("/admin/demos");
  return state;
}

export async function demoOutcomeAction(leadId: string, demoId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const state = await runAction(async () => {
    await recordDemoOutcome(user, demoId, formToObject(fd));
    return { ok: true, message: "Demo outcome saved" };
  });
  revalidatePath(`/admin/enquiries/${leadId}`);
  revalidatePath("/admin/demos");
  return state;
}

export async function convertLeadAction(leadId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let studentId = "";
  const state = await runAction(async () => {
    studentId = (await convertLead(user, leadId, formToObject(fd))).studentId;
  });
  if (!state?.ok) return state;
  revalidatePath("/admin/enquiries");
  revalidatePath("/admin/students");
  redirect(`/admin/students/${studentId}?converted=1`);
}
