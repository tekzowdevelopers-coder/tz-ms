import { apiHandler, readJson } from "@/lib/http";
import { getStudent, updateStudent } from "@/lib/students/service";

export async function GET(_req: Request, ctx: RouteContext<"/api/students/[id]">) {
  const { id } = await ctx.params;
  return apiHandler((user) => getStudent(user, id));
}

export async function PUT(req: Request, ctx: RouteContext<"/api/students/[id]">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    await updateStudent(user, id, await readJson(req));
    return getStudent(user, id);
  });
}
