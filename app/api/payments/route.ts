import { listPayments } from "@/lib/billing/service";
import { apiHandler } from "@/lib/http";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams;
  return apiHandler((user) =>
    listPayments(user, {
      q: s.get("q") ?? undefined,
      branchId: s.get("branchId") ?? undefined,
      from: s.get("from") ?? undefined,
      to: s.get("to") ?? undefined,
      page: Math.max(1, Number(s.get("page")) || 1),
    }),
  );
}
