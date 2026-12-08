import { createBatch, listBatches } from "@/lib/academics/service";
import { apiHandler, readJson } from "@/lib/http";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams;
  return apiHandler((user) => listBatches(user, { branchId: s.get("branchId") ?? undefined, mine: s.get("mine") === "1" }));
}

/** Body: { branchId, courseId, batchName, instructorId?, startDate, endDate?, capacity?, classDays: ["MON",…], startTime?, endTime? } */
export async function POST(req: Request) {
  return apiHandler(async (user) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    const input = Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v : v == null ? "" : String(v)]));
    return createBatch(user, { isActive: true, ...input });
  }, 201);
}
