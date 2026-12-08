import { addToBatch } from "@/lib/academics/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { enrolmentId, reason? } — transfers the student if they are in another batch. */
export async function POST(req: Request, ctx: RouteContext<"/api/batches/[id]/students">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => addToBatch(user, id, await readJson(req)), 201);
}
