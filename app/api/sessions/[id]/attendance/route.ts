import { markAttendance } from "@/lib/academics/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { "att_<enrolmentId>": "PRESENT"|"ABSENT"|…, topic?, correctionReason? } */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/attendance">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    const input = Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v : v == null ? "" : String(v)]));
    return markAttendance(user, id, input as Record<string, string>);
  });
}
