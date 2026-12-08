import { apiHandler, readJson } from "@/lib/http";
import { getLead, updateLead } from "@/lib/leads/service";

export async function GET(_req: Request, ctx: RouteContext<"/api/leads/[id]">) {
  const { id } = await ctx.params;
  return apiHandler((user) => getLead(user, id));
}

export async function PUT(req: Request, ctx: RouteContext<"/api/leads/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => updateLead(user, id, await readJson(req)));
}
