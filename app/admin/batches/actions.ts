"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import {
  addSession, addToBatch, batchInput, createBatch, generateSessions, markAttendance, removeFromBatch, saveSessionReport, updateBatch, updateSession,
} from "@/lib/academics/service";
import { requireUser } from "@/lib/permissions";

function refresh(batchId?: string, sessionId?: string) {
  revalidatePath("/admin/batches");
  revalidatePath("/admin/timetable");
  revalidatePath("/admin/attendance");
  revalidatePath("/instructor", "layout");
  if (batchId) revalidatePath(`/admin/batches/${batchId}`);
  if (sessionId) revalidatePath(`/admin/sessions/${sessionId}`);
}

export async function createBatchAction(_s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = "";
  const state = await runAction(async () => {
    id = (await createBatch(user, batchInput(fd))).id;
  });
  if (!state?.ok) return state;
  refresh();
  redirect(`/admin/batches/${id}`);
}

async function act(batchId: string | undefined, sessionId: string | undefined, fn: () => Promise<unknown>, message: string | ((r: unknown) => string)) {
  const state = await runAction(async () => {
    const r = await fn();
    return { ok: true, message: typeof message === "string" ? message : message(r) };
  });
  refresh(batchId, sessionId);
  return state;
}

export async function updateBatchAction(batchId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(batchId, undefined, () => updateBatch(user, batchId, batchInput(fd)), "Batch saved");
}

export async function addToBatchAction(batchId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(batchId, undefined, () => addToBatch(user, batchId, formToObject(fd)), "Student added to the batch");
}

export async function removeFromBatchAction(batchId: string, linkId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(batchId, undefined, () => removeFromBatch(user, linkId, formToObject(fd)), "Student removed; their history is kept");
}

export async function generateSessionsAction(batchId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(batchId, undefined, () => generateSessions(user, batchId, formToObject(fd)), (n) => `${n} classes scheduled`);
}

export async function addSessionAction(batchId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(batchId, undefined, () => addSession(user, batchId, formToObject(fd)), "Class added");
}

export async function updateSessionAction(sessionId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(undefined, sessionId, async () => refresh(await updateSession(user, sessionId, formToObject(fd))), "Class updated");
}

export async function markAttendanceAction(sessionId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(undefined, sessionId, async () => {
    const r = await markAttendance(user, sessionId, formToObject(fd));
    refresh(r.batchId);
    return r;
  }, (r) => ((r as { corrected: number }).corrected ? "Attendance corrected — the change is in the audit log" : "Attendance saved"));
}

export async function saveReportAction(sessionId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(undefined, sessionId, () => saveSessionReport(user, sessionId, formToObject(fd)), "Class report saved and visible to parents");
}
