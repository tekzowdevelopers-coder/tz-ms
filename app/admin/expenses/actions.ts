"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import { createCategory, createExpense, decideExpense, toggleCategory } from "@/lib/expenses/service";
import { requireUser } from "@/lib/permissions";

async function act(fn: () => Promise<unknown>, message: string): Promise<FormState> {
  const state = await runAction(async () => {
    await fn();
    return { ok: true, message };
  });
  revalidatePath("/admin/expenses");
  revalidatePath("/admin/reports");
  return state;
}

export async function createExpenseAction(_s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(() => createExpense(user, formToObject(fd)), "Expense recorded");
}

export async function decideExpenseAction(id: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  const decision = String(fd.get("decision"));
  return act(() => decideExpense(user, id, formToObject(fd)), decision === "APPROVED" ? "Approved" : "Rejected");
}

export async function createCategoryAction(_s: FormState, fd: FormData) {
  const user = await requireUser();
  return act(() => createCategory(user, formToObject(fd)), "Category saved");
}

export async function toggleCategoryAction(id: string): Promise<FormState> {
  const user = await requireUser();
  return act(() => toggleCategory(user, id), "Category updated");
}
