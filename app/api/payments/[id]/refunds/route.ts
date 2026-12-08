import { refundPayment } from "@/lib/billing/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { amount, reason, method? } */
export async function POST(req: Request, ctx: RouteContext<"/api/payments/[id]/refunds">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => ({ enrolmentId: await refundPayment(user, id, await readJson(req)) }), 201);
}
