import type { LeadStatus } from "@prisma/client";
import { apiHandler, readJson } from "@/lib/http";
import { LEAD_STATUS_LABELS } from "@/lib/leads/constants";
import { createLead, ensureLeadAccess, listLeads, type LeadView } from "@/lib/leads/service";

// GET /api/leads?q=&status=&branchId=&view=open|followups|closed|all&page=
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  return apiHandler(async (user) => {
    ensureLeadAccess(user);
    const status = sp.get("status");
    return listLeads(user, {
      q: sp.get("q") ?? undefined,
      status: status && status in LEAD_STATUS_LABELS ? (status as LeadStatus) : undefined,
      branchId: sp.get("branchId") ?? undefined,
      view: (["open", "followups", "closed", "all"].includes(sp.get("view") ?? "") ? sp.get("view") : "all") as LeadView,
      page: Math.max(1, Number(sp.get("page")) || 1),
    });
  });
}

export async function POST(req: Request) {
  return apiHandler(async (user) => createLead(user, await readJson(req)), 201);
}
