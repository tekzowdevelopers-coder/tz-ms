import { getSession, updateSession } from "@/lib/academics/service";
import { apiHandler, readJson } from "@/lib/http";

export async function GET(_req: Request, ctx: RouteContext<"/api/sessions/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    const s = await getSession(user, id);
    return { ...s, progress: Object.fromEntries(s.progress) };
  });
}

/** Body: { action: "CANCEL"|"RESCHEDULE"|"TOPIC", sessionDate?, startTime?, endTime?, topic?, reason? } */
export async function PATCH(req: Request, ctx: RouteContext<"/api/sessions/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => ({ batchId: await updateSession(user, id, await readJson(req)) }));
}
