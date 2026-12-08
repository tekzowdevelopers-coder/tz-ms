import { getBatch } from "@/lib/academics/service";
import { apiHandler } from "@/lib/http";

export async function GET(_req: Request, ctx: RouteContext<"/api/batches/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    const b = await getBatch(user, id);
    return { ...b, progress: Object.fromEntries(b.progress) };
  });
}
