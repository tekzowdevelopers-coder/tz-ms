import { createEnrolment, getEnrolment, listEnrolments } from "@/lib/billing/service";
import { apiHandler, readJson } from "@/lib/http";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams;
  return apiHandler((user) =>
    listEnrolments(user, {
      q: s.get("q") ?? undefined,
      branchId: s.get("branchId") ?? undefined,
      dues: s.get("dues") === "1",
      page: Math.max(1, Number(s.get("page")) || 1),
    }),
  );
}

export async function POST(req: Request) {
  return apiHandler(async (user) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    const input = Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, v == null ? "" : String(v)]));
    const e = await createEnrolment(user, input);
    return getEnrolment(user, e.id);
  }, 201);
}
