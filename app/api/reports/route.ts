import { apiHandler } from "@/lib/http";
import { AppError, AuthorizationError } from "@/lib/errors";
import { REPORT_ROLES, financeReport } from "@/lib/reports/service";
import { canAccessAny } from "@/lib/permissions";

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD&branchId= */
export async function GET(req: Request) {
  const s = new URL(req.url).searchParams;
  return apiHandler(async (user) => {
    if (!canAccessAny(user, [...REPORT_ROLES])) throw new AuthorizationError();
    const from = s.get("from") ?? "";
    const to = s.get("to") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new AppError("from and to are required (YYYY-MM-DD)", 400);
    return financeReport(user, { from, to, branchId: s.get("branchId") ?? undefined });
  });
}
