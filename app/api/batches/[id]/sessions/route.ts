import { addSession, generateSessions } from "@/lib/academics/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { from, count } to generate on class days, or { sessionDate, startTime?, endTime?, topic? } for one class. */
export async function POST(req: Request, ctx: RouteContext<"/api/batches/[id]/sessions">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    if (body && "count" in body) return { created: await generateSessions(user, id, body) };
    return addSession(user, id, body);
  }, 201);
}
