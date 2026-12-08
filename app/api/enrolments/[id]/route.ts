import { changeEnrolmentStatus, getEnrolment } from "@/lib/billing/service";
import { apiHandler, readJson } from "@/lib/http";

export async function GET(_req: Request, ctx: RouteContext<"/api/enrolments/[id]">) {
  const { id } = await ctx.params;
  return apiHandler((user) => getEnrolment(user, id));
}

/** Body: { status, reason } */
export async function PATCH(req: Request, ctx: RouteContext<"/api/enrolments/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    await changeEnrolmentStatus(user, id, await readJson(req));
    return getEnrolment(user, id);
  });
}
