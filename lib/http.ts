import "server-only";
import { NextResponse } from "next/server";
import { AppError, ValidationError } from "@/lib/errors";
import { getCurrentUser, type CurrentUser } from "@/lib/permissions";

/** Wraps a route handler: requires a session and maps known errors to JSON responses. */
export async function apiHandler(fn: (user: CurrentUser) => Promise<unknown>, successStatus = 200) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ data: await fn(user) }, { status: successStatus });
  } catch (e) {
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message, fieldErrors: e.fieldErrors }, { status: 422 });
    if (e instanceof AppError) return NextResponse.json({ error: e.message, details: e.details }, { status: e.status });
    throw e;
  }
}

export async function readJson(req: Request) {
  try {
    return await req.json();
  } catch {
    throw new AppError("Invalid JSON body", 400);
  }
}
