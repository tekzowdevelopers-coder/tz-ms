import { apiHandler, readJson } from "@/lib/http";
import { createParentLogin } from "@/lib/parent/service";

/** Body: { email } — creates the parent's portal login, or issues a new temporary password if one exists. */
export async function POST(req: Request, ctx: RouteContext<"/api/students/[id]/parents/[parentId]/login">) {
  const { id, parentId } = await ctx.params;
  return apiHandler(async (user) => {
    const r = await createParentLogin(user, id, parentId, await readJson(req));
    return { email: r.email, temporaryPassword: r.password, reset: r.reset };
  }, 201);
}
