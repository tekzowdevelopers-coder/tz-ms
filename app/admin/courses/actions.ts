"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formToObject, runAction, type FormState } from "@/lib/actions";
import { createCourse, createPackage, retirePrice, setPrice, updateCourse, updatePackage } from "@/lib/courses/service";
import { requireUser } from "@/lib/permissions";

export async function createCourseAction(_s: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  let id = "";
  const state = await runAction(async () => {
    id = (await createCourse(user, formToObject(fd))).id;
  });
  if (!state?.ok) return state;
  revalidatePath("/admin/courses");
  redirect(`/admin/courses/${id}`);
}

async function courseAction(courseId: string, fn: () => Promise<unknown>, message: string): Promise<FormState> {
  const state = await runAction(async () => {
    await fn();
    return { ok: true, message };
  });
  revalidatePath(`/admin/courses/${courseId}`);
  revalidatePath("/admin/courses");
  return state;
}

export async function updateCourseAction(courseId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return courseAction(courseId, () => updateCourse(user, courseId, formToObject(fd)), "Course saved");
}

export async function createPackageAction(courseId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return courseAction(courseId, () => createPackage(user, courseId, formToObject(fd)), "Package added");
}

export async function updatePackageAction(courseId: string, packageId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return courseAction(courseId, () => updatePackage(user, courseId, packageId, formToObject(fd)), "Package saved");
}

export async function setPriceAction(courseId: string, _s: FormState, fd: FormData) {
  const user = await requireUser();
  return courseAction(courseId, () => setPrice(user, formToObject(fd)), "Price saved. The previous price ends the day before.");
}

export async function retirePriceAction(courseId: string, priceId: string): Promise<FormState> {
  const user = await requireUser();
  return courseAction(courseId, () => retirePrice(user, priceId), "Scheduled price removed");
}
