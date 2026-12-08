import { saveSessionReport } from "@/lib/academics/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { topic?, description, skillsLearned?, homework?, "remark_<enrolmentId>"? } */
export async function POST(req: Request, ctx: RouteContext<"/api/sessions/[id]/report">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    const input = Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v : v == null ? "" : String(v)]));
    return { batchId: await saveSessionReport(user, id, input as Record<string, string>) };
  });
}
