import { NextResponse } from "next/server";
import { createBranch, listBranches } from "@/lib/branches/service";
import { AuthorizationError, getCurrentUser, hasRole } from "@/lib/permissions";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasRole(user, "BRANCH_ADMIN", "ACCOUNTANT")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({ data: await listBranches(user) });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const result = await createBranch(user, body);
    return result.ok
      ? NextResponse.json({ data: result.data }, { status: 201 })
      : NextResponse.json({ error: result.error, fieldErrors: result.fieldErrors }, { status: 422 });
  } catch (e) {
    if (e instanceof AuthorizationError) return NextResponse.json({ error: e.message }, { status: 403 });
    throw e;
  }
}
