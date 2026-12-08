"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import { requireUser } from "@/lib/permissions";
import { createStudent, linkParent, unlinkParent, updateParent, updateParentLink, updateStudent } from "@/lib/students/service";

export async function createStudentAction(_s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = "";
  const state = await runAction(async () => {
    id = (await createStudent(user, formToObject(fd))).id;
  });
  if (!state?.ok) return state;
  revalidatePath("/admin/students");
  redirect(`/admin/students/${id}`);
}

function studentAction(fn: (user: Awaited<ReturnType<typeof requireUser>>, fd: FormData) => Promise<void>, message: string) {
  return async (studentId: string, fd: FormData): Promise<FormState> => {
    const user = await requireUser();
    const state = await runAction(async () => {
      await fn(user, fd);
      return { ok: true, message };
    });
    revalidatePath(`/admin/students/${studentId}`);
    return state;
  };
}

export async function updateStudentAction(studentId: string, _s: FormState, fd: FormData) {
  return studentAction((u, f) => updateStudent(u, studentId, formToObject(f)), "Profile saved")(studentId, fd);
}

export async function linkParentAction(studentId: string, _s: FormState, fd: FormData) {
  return studentAction((u, f) => linkParent(u, studentId, formToObject(f)), "Parent linked")(studentId, fd);
}

export async function updateParentLinkAction(studentId: string, parentId: string, _s: FormState, fd: FormData) {
  return studentAction((u, f) => updateParentLink(u, studentId, parentId, formToObject(f)), "Saved")(studentId, fd);
}

export async function updateParentAction(studentId: string, parentId: string, _s: FormState, fd: FormData) {
  return studentAction((u, f) => updateParent(u, studentId, parentId, formToObject(f)), "Contact details saved")(studentId, fd);
}

export async function unlinkParentAction(studentId: string, parentId: string, _s: FormState, fd: FormData) {
  return studentAction((u) => unlinkParent(u, studentId, parentId), "Parent removed")(studentId, fd);
}

export async function parentLoginAction(studentId: string, parentId: string, _s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const { createParentLogin } = await import("@/lib/parent/service");
  const state = await runAction(async () => {
    const r = await createParentLogin(user, studentId, parentId, formToObject(fd));
    return {
      ok: true,
      message: `${r.reset ? "New temporary password" : `Portal login created for ${r.email}. Temporary password`}: ${r.password} — share it privately; they must change it at first sign-in.`,
    };
  });
  revalidatePath(`/admin/students/${studentId}`);
  return state;
}
