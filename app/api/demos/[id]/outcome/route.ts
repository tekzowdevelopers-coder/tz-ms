import { apiHandler, readJson } from "@/lib/http";
import { recordDemoOutcome } from "@/lib/leads/service";

// POST { status: "COMPLETED" | "CANCELLED", outcome?, feedback?, nextFollowUpAt? }
export async function POST(req: Request, ctx: RouteContext<"/api/demos/[id]/outcome">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    await recordDemoOutcome(user, id, await readJson(req));
    return { id };
  });
}
