"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createBranch, updateBranch, type FieldErrors } from "@/lib/branches/service";
import { AuthorizationError, requireUser } from "@/lib/permissions";

export type BranchFormState = { error?: string; fieldErrors?: FieldErrors } | undefined;

function readForm(formData: FormData) {
  return {
    branchCode: String(formData.get("branchCode") ?? ""),
    branchName: String(formData.get("branchName") ?? ""),
    address: String(formData.get("address") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    isActive: formData.get("isActive") === "on",
  };
}

export async function saveBranch(branchId: string | null, _state: BranchFormState, formData: FormData): Promise<BranchFormState> {
  const user = await requireUser();
  try {
    const result = branchId ? await updateBranch(user, branchId, readForm(formData)) : await createBranch(user, readForm(formData));
    if (!result.ok) return { error: result.error, fieldErrors: result.fieldErrors };
  } catch (e) {
    if (e instanceof AuthorizationError) return { error: e.message };
    throw e;
  }
  revalidatePath("/admin/branches");
  redirect("/admin/branches");
}
