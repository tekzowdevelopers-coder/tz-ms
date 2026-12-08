import { apiHandler, readJson } from "@/lib/http";
import { createStaff, listStaff } from "@/lib/staff/service";

export async function GET() {
  return apiHandler((user) => listStaff(user, {}));
}

/** Body: { fullName, email, phone?, role, branchId } — returns the one-time temporary password. */
export async function POST(req: Request) {
  return apiHandler(async (user) => {
    const { user: u, password } = await createStaff(user, await readJson(req));
    return { id: u.id, email: u.email, temporaryPassword: password };
  }, 201);
}
