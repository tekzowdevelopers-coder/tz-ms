"use server";

import { revalidatePath } from "next/cache";
import { runAction, type FormState } from "@/lib/actions";
import { markAllRead, markRead } from "@/lib/notifications/service";
import { requireUser } from "@/lib/permissions";

export async function markReadAction(id: string): Promise<FormState> {
  const user = await requireUser();
  const s = await runAction(() => markRead(user, id));
  revalidatePath("/", "layout");
  return s;
}

export async function markAllReadAction(): Promise<FormState> {
  const user = await requireUser();
  const s = await runAction(() => markAllRead(user));
  revalidatePath("/", "layout");
  return s;
}
