import { waiveInstallment } from "@/lib/billing/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { amount, reason } */
export async function POST(req: Request, ctx: RouteContext<"/api/installments/[id]/waive">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => ({ enrolmentId: await waiveInstallment(user, id, await readJson(req)) }));
}
