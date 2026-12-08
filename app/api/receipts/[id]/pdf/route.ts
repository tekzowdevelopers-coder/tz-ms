import { NextResponse } from "next/server";
import { renderReceiptPdf } from "@/lib/billing/receipt-pdf";
import { getReceipt } from "@/lib/billing/service";
import { AppError } from "@/lib/errors";
import { getCurrentUser } from "@/lib/permissions";

/** Receipt PDF for finance staff, or a parent allowed to see this child's fees. */
export async function GET(req: Request, ctx: RouteContext<"/api/receipts/[id]/pdf">) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const receipt = await getReceipt(user, id);
    const pdf = await renderReceiptPdf(receipt);
    const download = new URL(req.url).searchParams.get("download") === "1";
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${receipt.receiptNumber}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
