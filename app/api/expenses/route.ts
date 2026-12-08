import { createExpense, listExpenses } from "@/lib/expenses/service";
import { apiHandler, readJson } from "@/lib/http";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams;
  return apiHandler((user) => listExpenses(user, { branchId: s.get("branchId") ?? undefined, from: s.get("from") ?? undefined, to: s.get("to") ?? undefined }));
}

/** Body: { branchId, categoryId, description, amount, expenseDate, paymentMethod?, vendorName? } */
export async function POST(req: Request) {
  return apiHandler(async (user) => createExpense(user, await readJson(req)), 201);
}
