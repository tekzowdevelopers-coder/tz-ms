"use server";

import { revalidatePath } from "next/cache";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import { requireUser } from "@/lib/permissions";
import { addRole, createStaff, removeRole, resetPassword, setActive, updateStaffProfile } from "@/lib/staff/service";
import { addInstructorRemark, deleteInstructorRemark } from "@/lib/staff/remarks";

async function staffAction(fn: () => Promise<FormState | void>): Promise<FormState> {
  const state = await runAction(fn);
  revalidatePath("/admin/staff");
  return state;
}

export async function createStaffAction(_s: FormState, fd: FormData) {
  const user = await requireUser();
  return staffAction(async () => {
    const { user: created, password } = await createStaff(user, formToObject(fd));
    return { ok: true, message: `Login created for ${created.email}. Temporary password: ${password} — share it privately; they must change it at first sign-in.` };
  });
}

export async function addRoleAction(userId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return staffAction(async () => {
    await addRole(user, userId, formToObject(fd));
    return { ok: true, message: "Role added" };
  });
}

export async function removeRoleAction(userId: string, roleId: string): Promise<FormState> {
  const user = await requireUser();
  return staffAction(async () => {
    await removeRole(user, userId, roleId);
    return { ok: true, message: "Role removed" };
  });
}

export async function setActiveAction(userId: string, active: boolean): Promise<FormState> {
  const user = await requireUser();
  return staffAction(async () => {
    await setActive(user, userId, active);
    return { ok: true, message: active ? "Account re-activated" : "Account deactivated — they can no longer sign in" };
  });
}

export async function resetPasswordAction(userId: string): Promise<FormState> {
  const user = await requireUser();
  return staffAction(async () => {
    const password = await resetPassword(user, userId);
    return { ok: true, message: `New temporary password: ${password} — share it privately.` };
  });
}

export async function updateStaffAction(userId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return staffAction(async () => {
    await updateStaffProfile(user, userId, formToObject(fd));
    return { ok: true, message: "Saved" };
  });
}

export async function addRemarkAction(instructorId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return staffAction(async () => {
    await addInstructorRemark(user, instructorId, formToObject(fd));
    return { ok: true, message: "Remark saved — visible to admins only" };
  });
}

export async function deleteRemarkAction(remarkId: string): Promise<FormState> {
  const user = await requireUser();
  return staffAction(async () => {
    await deleteInstructorRemark(user, remarkId);
    return { ok: true, message: "Remark deleted" };
  });
}
