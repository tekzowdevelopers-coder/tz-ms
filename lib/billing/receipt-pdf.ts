import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatRs, toPaise } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "./constants";
import type { getReceipt } from "./service";

type Receipt = Awaited<ReturnType<typeof getReceipt>>;

const NAVY = rgb(17 / 255, 30 / 255, 70 / 255);
const CYAN = rgb(26 / 255, 199 / 255, 251 / 255);
const GREY = rgb(0.42, 0.45, 0.5);
const LINE = rgb(0.88, 0.9, 0.93);

/** Standard PDF fonts only cover Latin-1; replace anything else so drawing never throws. */
const safe = (s: string | null | undefined) =>
  (s ?? "").replace(/[–—]/g, "-").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/₹/g, "Rs.").replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");

/** Builds an A5-landscape-ish receipt PDF (A4 portrait, top half) for a payment. */
export async function renderReceiptPdf(r: Receipt): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Receipt ${r.receiptNumber}`);
  doc.setAuthor(safe(r.payment.branch.organization.name));
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const { width } = page.getSize();
  const M = 48;
  const p = r.payment;

  const text = (pg: PDFPage, s: string, x: number, y: number, o: { size?: number; f?: PDFFont; color?: ReturnType<typeof rgb>; right?: boolean } = {}) => {
    const size = o.size ?? 10;
    const f = o.f ?? font;
    const str = safe(s);
    pg.drawText(str, { x: o.right ? x - f.widthOfTextAtSize(str, size) : x, y, size, font: f, color: o.color ?? NAVY });
  };

  // Header band
  page.drawRectangle({ x: 0, y: 841.89 - 110, width, height: 110, color: NAVY });
  page.drawRectangle({ x: 0, y: 841.89 - 114, width, height: 4, color: CYAN });
  text(page, p.branch.organization.name, M, 790, { size: 20, f: bold, color: rgb(1, 1, 1) });
  text(page, p.branch.branchName, M, 770, { size: 10, color: rgb(0.8, 0.86, 0.95) });
  const addr = [p.branch.address, p.branch.phone, p.branch.email].filter(Boolean).join("  |  ");
  if (addr) text(page, addr, M, 756, { size: 8.5, color: rgb(0.8, 0.86, 0.95) });
  text(page, "PAYMENT RECEIPT", width - M, 790, { size: 14, f: bold, color: CYAN, right: true });
  text(page, r.receiptNumber, width - M, 772, { size: 10, color: rgb(1, 1, 1), right: true });

  let y = 690;
  const pair = (label: string, value: string, x: number) => {
    text(page, label.toUpperCase(), x, y, { size: 7.5, color: GREY });
    text(page, value, x, y - 14, { size: 11, f: bold });
  };
  pair("Student", `${p.enrolment.student.fullName} (${p.enrolment.student.studentCode})`, M);
  pair("Receipt date", formatDateTime(r.issuedAt), width / 2 + 20);
  y -= 44;
  pair("Course", `${p.enrolment.package.course.courseName} - ${p.enrolment.package.packageName}`, M);
  pair("Enrolment", p.enrolment.enrolmentNumber, width / 2 + 20);
  y -= 44;
  pair("Payment method", `${PAYMENT_METHOD_LABELS[p.paymentMethod] ?? p.paymentMethod}${p.transactionReference ? `  (${p.transactionReference})` : ""}`, M);
  pair("Payment no.", p.paymentNumber, width / 2 + 20);

  // Allocation table
  y -= 50;
  page.drawRectangle({ x: M, y: y - 6, width: width - 2 * M, height: 22, color: rgb(0.95, 0.97, 0.99) });
  text(page, "Applied to", M + 10, y, { size: 9, f: bold });
  text(page, "Due date", M + 250, y, { size: 9, f: bold });
  text(page, "Amount", width - M - 10, y, { size: 9, f: bold, right: true });
  y -= 24;
  const allocs = p.allocations.slice().sort((a, b) => a.installment.installmentNumber - b.installment.installmentNumber);
  for (const a of allocs) {
    text(page, `Instalment ${a.installment.installmentNumber}`, M + 10, y);
    text(page, formatDate(a.installment.dueDate), M + 250, y);
    text(page, formatRs(toPaise(a.allocatedAmount)), width - M - 10, y, { right: true });
    y -= 6;
    page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.5, color: LINE });
    y -= 14;
  }

  y -= 8;
  text(page, "Amount received", width - M - 160, y, { size: 11, f: bold, right: true });
  text(page, formatRs(toPaise(p.amount)), width - M - 10, y, { size: 14, f: bold, right: true });
  const refunded = p.refunds.reduce((s, x) => s + toPaise(x.amount), 0);
  if (refunded > 0) {
    y -= 20;
    text(page, "Refunded", width - M - 160, y, { size: 10, color: rgb(0.75, 0.2, 0.2), right: true });
    text(page, `- ${formatRs(refunded)}`, width - M - 10, y, { size: 10, color: rgb(0.75, 0.2, 0.2), right: true });
  }

  y -= 40;
  text(page, `Received by ${p.receiver?.fullName ?? "STEMHub staff"} on ${formatDateTime(p.paymentDate)}.`, M, y, { size: 9, color: GREY });
  if (p.status === "REFUNDED") {
    y -= 16;
    text(page, "This payment has been fully refunded.", M, y, { size: 9, f: bold, color: rgb(0.75, 0.2, 0.2) });
  }
  y -= 16;
  text(page, "This is a computer-generated receipt and does not require a signature. Amounts in Indian Rupees (INR).", M, y, { size: 8, color: GREY });

  return doc.save();
}
