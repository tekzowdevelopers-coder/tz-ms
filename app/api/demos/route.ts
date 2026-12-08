import { apiHandler, readJson } from "@/lib/http";
import { ensureLeadAccess, listDemos, scheduleDemo } from "@/lib/leads/service";
import { AppError } from "@/lib/errors";

// GET /api/demos?view=upcoming|pending|completed|all&branchId=&page=
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  return apiHandler(async (user) => {
    ensureLeadAccess(user);
    const view = sp.get("view");
    return listDemos(user, {
      view: view === "upcoming" || view === "pending" || view === "completed" ? view : "all",
      branchId: sp.get("branchId") ?? undefined,
      page: Math.max(1, Number(sp.get("page")) || 1),
    });
  });
}

// POST /api/demos  { leadId, scheduledAt: "YYYY-MM-DDTHH:mm" (IST), durationMinutes?, instructorId? }
export async function POST(req: Request) {
  return apiHandler(async (user) => {
    const body = await readJson(req);
    if (typeof body?.leadId !== "string") throw new AppError("leadId is required", 422);
    return scheduleDemo(user, body.leadId, body);
  }, 201);
}
