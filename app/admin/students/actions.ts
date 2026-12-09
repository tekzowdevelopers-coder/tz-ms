"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { messages, whatsappUrl } from "@/lib/whatsapp";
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
    const h = await headers();
    const origin = process.env.NEXT_PUBLIC_APP_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
    const url = `${origin.replace(/\/$/, "")}/login`;
    const text = messages.parentPortalLogin({ ...r, email: r.email ?? "", url });
    return {
      ok: true,
      message: r.reset ? "New temporary password issued. Their old password and sessions no longer work." : `Portal login created for ${r.email}.`,
      data: { email: r.email, password: r.password, parentName: r.parentName, url, text, whatsapp: whatsappUrl(r.phone, text) },
    };
  });
  revalidatePath(`/admin/students/${studentId}`);
  return state;
}
