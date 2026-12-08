import { decideExpense } from "@/lib/expenses/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { decision: "APPROVED"|"REJECTED", reason? } */
export async function PATCH(req: Request, ctx: RouteContext<"/api/expenses/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    await decideExpense(user, id, await readJson(req));
    return { ok: true };
  });
}
