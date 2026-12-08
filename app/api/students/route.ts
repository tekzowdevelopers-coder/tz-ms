import type { StudentStatus } from "@prisma/client";
import { AuthorizationError } from "@/lib/errors";
import { apiHandler, readJson } from "@/lib/http";
import { STUDENT_STATUS_LABELS } from "@/lib/leads/constants";
import { STUDENT_VIEWERS, canAccessAny } from "@/lib/permissions";
import { createStudent, listStudents } from "@/lib/students/service";

export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  return apiHandler(async (user) => {
    if (!canAccessAny(user, STUDENT_VIEWERS)) throw new AuthorizationError();
    const status = sp.get("status");
    return listStudents(user, {
      q: sp.get("q") ?? undefined,
      status: status && status in STUDENT_STATUS_LABELS ? (status as StudentStatus) : undefined,
      branchId: sp.get("branchId") ?? undefined,
      page: Math.max(1, Number(sp.get("page")) || 1),
    });
  });
}

export async function POST(req: Request) {
  return apiHandler(async (user) => createStudent(user, await readJson(req)), 201);
}
