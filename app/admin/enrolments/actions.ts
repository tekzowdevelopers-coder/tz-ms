"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import {
  changeEnrolmentStatus, createEnrolment, recordPayment, refundPayment, rescheduleInstallment, waiveInstallment,
} from "@/lib/billing/service";
import { requireUser } from "@/lib/permissions";

export async function createEnrolmentAction(_s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = "";
  const state = await runAction(async () => {
    id = (await createEnrolment(user, formToObject(fd))).id;
  });
  if (!state?.ok) return state;
  revalidatePath("/admin/enrolments");
  redirect(`/admin/enrolments/${id}?created=1`);
}

async function enrolmentAction(enrolmentId: string, fn: () => Promise<unknown>, message: string): Promise<FormState> {
  const state = await runAction(async () => {
    await fn();
    return { ok: true, message };
  });
  revalidatePath(`/admin/enrolments/${enrolmentId}`);
  revalidatePath("/admin/payments");
  return state;
}

export async function recordPaymentAction(enrolmentId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let receiptId: string | undefined;
  const state = await enrolmentAction(enrolmentId, async () => {
    receiptId = (await recordPayment(user, enrolmentId, formToObject(fd))).receipt?.id;
  }, "Payment recorded and receipt issued");
  return state?.ok ? { ...state, conflict: { receiptId } } : state;
}

export async function refundAction(enrolmentId: string, paymentId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return enrolmentAction(enrolmentId, () => refundPayment(user, paymentId, formToObject(fd)), "Refund recorded");
}

export async function waiveAction(enrolmentId: string, installmentId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return enrolmentAction(enrolmentId, () => waiveInstallment(user, installmentId, formToObject(fd)), "Waiver recorded");
}

export async function rescheduleAction(enrolmentId: string, installmentId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return enrolmentAction(enrolmentId, () => rescheduleInstallment(user, installmentId, formToObject(fd)), "Due date changed");
}

export async function statusAction(enrolmentId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return enrolmentAction(enrolmentId, () => changeEnrolmentStatus(user, enrolmentId, formToObject(fd)), "Status updated");
}
