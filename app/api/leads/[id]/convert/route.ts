import { apiHandler, readJson } from "@/lib/http";
import { convertLead } from "@/lib/leads/convert";

// Body: { studentMode, existingStudentId?, fullName, dateOfBirth?, schoolName?, gradeGroupId?, admissionDate?,
//         parentMode, existingParentId?, parentName?, parentPhone?, parentEmail?, relationship, canViewFinance? }
export async function POST(req: Request, ctx: RouteContext<"/api/leads/[id]/convert">) {
  const { id } = await ctx.params;
  return apiHandler(async (user) => convertLead(user, id, await readJson(req)), 201);
}
