import { recordPayment } from "@/lib/billing/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { amount, paymentMethod, transactionReference?, paymentDate, allocation?: "AUTO"|"MANUAL", alloc_<installmentId>? } */
export async function POST(req: Request, ctx: RouteContext<"/api/enrolments/[id]/payments">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    const input = Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)]));
    return recordPayment(user, id, input);
  }, 201);
}
