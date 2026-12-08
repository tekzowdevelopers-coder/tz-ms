import { apiHandler, readJson } from "@/lib/http";
import { getStudent, linkParent } from "@/lib/students/service";

// POST { parentMode, existingParentId?, parentName?, parentPhone?, parentEmail?, relationship, isPrimary?, canViewFinance? }
export async function POST(req: Request, ctx: RouteContext<"/api/students/[id]/parents">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => {
    await linkParent(user, id, await readJson(req));
    return (await getStudent(user, id)).parents;
  }, 201);
}
