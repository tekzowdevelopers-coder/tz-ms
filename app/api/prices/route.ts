import { setPrice } from "@/lib/courses/service";
import { apiHandler, readJson } from "@/lib/http";

/** Body: { branchId, packageId, gradeGroupId, feeAmount, effectiveFrom } — closes the current price the day before. */
export async function POST(req: Request) {
  return apiHandler(async (user) => setPrice(user, await readJson(req)), 201);
}
