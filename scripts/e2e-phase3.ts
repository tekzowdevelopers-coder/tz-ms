/**
 * End-to-end check of Phase 3 (courses, pricing, enrolments, payments, receipts, refunds, waivers)
 * through the HTTP API as different roles, plus direct database invariants.
 * Needs the app running (BASE_URL, default http://localhost:3123). Creates records tagged "E2E".
 *   npx tsx --env-file=.env scripts/e2e-phase3.ts
 */
import { PrismaClient } from "@prisma/client";
import { SESSION_COOKIE, passwordVersion, signSession } from "../lib/auth/token";

const BASE = process.env.BASE_URL ?? "http://localhost:3123";
const prisma = new PrismaClient();
let failures = 0;

async function as(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const cookie = `${SESSION_COOKIE}=${await signSession({ userId: user.id, pwv: await passwordVersion((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).passwordHash) })}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get("content-type") ?? "";
    const json = type.includes("json") ? await res.json().catch(() => ({})) : {};
    const bytes = type.includes("pdf") ? new Uint8Array(await res.arrayBuffer()) : null;
    return { status: res.status, json, type, bytes };
  };
  return call;
}

function check(name: string, ok: boolean, detail?: unknown) {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      ${String(JSON.stringify(detail)).slice(0, 500)}`}`);
}

const istToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const plusDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

async function expectDbError(name: string, fn: () => Promise<unknown>, pattern: RegExp) {
  try {
    await fn();
    check(name, false, "no error raised");
  } catch (e) {
    check(name, pattern.test(String(e)), String(e).slice(0, 300));
  }
}

async function main() {
  const admin = await as("superadmin@stemhub.local");
  const rrn = await as("rrnagar.admin@stemhub.local");
  const hsr = await as("hosur.admin@stemhub.local");
  const acc = await as("accounts@stemhub.local");
  const parentUser = await as("parent@stemhub.local");
  const branches = Object.fromEntries((await prisma.branch.findMany()).map((b) => [b.branchCode, b.id]));
  const grade46 = await prisma.gradeGroup.findFirstOrThrow({ where: { minimumGrade: 4 } });
  const pkg6 = await prisma.coursePackage.findFirstOrThrow({ where: { packageName: "Robotics 6 Months" } });
  const today = istToday();

  // ── Pricing ──
  const badPrice = await rrn("POST", "/api/prices", { branchId: branches.RRN, packageId: pkg6.id, gradeGroupId: grade46.id, feeAmount: "1", effectiveFrom: today });
  check("Branch admin cannot change prices", badPrice.status === 403, badPrice);

  const tomorrow = plusDays(today, 1);
  const newPrice = await admin("POST", "/api/prices", { branchId: branches.RRN, packageId: pkg6.id, gradeGroupId: grade46.id, feeAmount: "22,000", effectiveFrom: tomorrow });
  check("Super Admin schedules a new price from tomorrow", newPrice.status === 201, newPrice);
  const closed = await prisma.coursePrice.findFirst({
    where: { branchId: branches.RRN, packageId: pkg6.id, gradeGroupId: grade46.id, isActive: true, effectiveUntil: new Date(`${today}T00:00:00Z`) },
  });
  check("The current price now ends today (not overwritten)", Boolean(closed) && Number(closed!.feeAmount) === 21000, closed);
  const clash = await admin("POST", "/api/prices", { branchId: branches.RRN, packageId: pkg6.id, gradeGroupId: grade46.id, feeAmount: "23000", effectiveFrom: tomorrow });
  check("A second price on the same start date is refused", clash.status === 409, clash);

  // ── Student + enrolment ──
  const phone = `9${String(Date.now()).slice(-9)}`;
  const st = await rrn("POST", "/api/students", {
    branchId: branches.RRN, fullName: "E2E Billing", gradeGroupId: grade46.id, parentMode: "NEW", parentName: "E2E Billing Parent", parentPhone: phone, relationship: "Mother",
  });
  check("Create student", st.status === 201, st);
  const studentId = st.json.data?.id;

  const noReason = await rrn("POST", "/api/enrolments", { studentId, packageId: pkg6.id, gradeGroupId: grade46.id, startDate: today, discountAmount: "1001" });
  check("Discount without a reason is rejected", noReason.status === 422 && Boolean(noReason.json.fieldErrors?.discountReason), noReason);

  const accEnrol = await acc("POST", "/api/enrolments", { studentId, packageId: pkg6.id, gradeGroupId: grade46.id, startDate: today });
  check("Accountant cannot create enrolments", accEnrol.status === 403, accEnrol);

  const badCustom = await rrn("POST", "/api/enrolments", {
    studentId, packageId: pkg6.id, gradeGroupId: grade46.id, startDate: today, installmentMode: "CUSTOM", amount_1: "10000", amount_2: "10000",
  });
  check("Custom instalments that do not add up are rejected", badCustom.status === 422, badCustom);

  const enr = await rrn("POST", "/api/enrolments", {
    studentId, packageId: pkg6.id, gradeGroupId: grade46.id, startDate: today, discountAmount: "1001", discountReason: "E2E sibling discount",
  });
  const e = enr.json.data;
  check("Enrolment created with today's price", enr.status === 201 && Number(e?.courseFee) === 21000 && Number(e?.finalFee) === 19999, enr);
  check("Enrolment number format", /^ENR-RRN-\d{4}-\d{4}$/.test(e?.enrolmentNumber ?? ""), e?.enrolmentNumber);
  const amounts = e?.schedule?.rows?.map((r: { due: number }) => r.due);
  check("Equal split: whole rupees, remainder on the first", JSON.stringify(amounts) === JSON.stringify([1000000, 999900]), amounts);
  const due2 = e?.schedule?.rows?.[1]?.dueDate?.slice(0, 10);
  const [y, m, d] = today.split("-").map(Number);
  const exp2 = new Date(Date.UTC(y, m - 1 + 2, 1));
  exp2.setUTCDate(Math.min(d, new Date(Date.UTC(exp2.getUTCFullYear(), exp2.getUTCMonth() + 1, 0)).getUTCDate()));
  check("Second instalment due at start + 2 months", due2 === exp2.toISOString().slice(0, 10), { due2, expected: exp2 });

  const dup = await rrn("POST", "/api/enrolments", { studentId, packageId: pkg6.id, gradeGroupId: grade46.id, startDate: today });
  check("Second active enrolment in the same package is refused", dup.status === 409, dup);

  const hsrView = await hsr("GET", `/api/enrolments/${e.id}`);
  check("Hosur admin cannot open an RR Nagar enrolment", hsrView.status === 404 || hsrView.status === 403, hsrView.status);
  const accView = await acc("GET", `/api/enrolments/${e.id}`);
  check("Accountant can view it", accView.status === 200, accView.status);

  // ── Payments ──
  const over = await acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "20000", paymentMethod: "CASH", paymentDate: today });
  check("Over-payment is rejected", over.status === 422, over);
  const noRef = await acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "100", paymentMethod: "UPI", paymentDate: today });
  check("UPI payment needs a reference", noRef.status === 422 && Boolean(noRef.json.fieldErrors?.transactionReference), noRef);
  const future = await acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "100", paymentMethod: "CASH", paymentDate: tomorrow });
  check("Future-dated payment is rejected", future.status === 422, future);
  const hsrPay = await hsr("POST", `/api/enrolments/${e.id}/payments`, { amount: "100", paymentMethod: "CASH", paymentDate: today });
  check("Another branch cannot take a payment", hsrPay.status === 403, hsrPay);

  const pay1 = await acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "12000", paymentMethod: "UPI", transactionReference: "E2E-UPI-1", paymentDate: today });
  check("Payment recorded with a receipt", pay1.status === 201 && /^RCP-RRN-\d{4}-\d{5}$/.test(pay1.json.data?.receipt?.receiptNumber ?? ""), pay1);
  let view = (await acc("GET", `/api/enrolments/${e.id}`)).json.data;
  check(
    "Auto-allocation pays the oldest instalment first",
    view.schedule.rows[0].paid === 1000000 && view.schedule.rows[0].status === "PAID" && view.schedule.rows[1].paid === 200000 && view.schedule.rows[1].status === "PARTIAL",
    view.schedule.rows,
  );

  const manualBad = await acc("POST", `/api/enrolments/${e.id}/payments`, {
    amount: "500", paymentMethod: "CASH", paymentDate: today, allocation: "MANUAL", [`alloc_${view.schedule.rows[1].id}`]: "400",
  });
  check("Manual allocation must cover the full amount", manualBad.status === 422, manualBad);

  // ── Receipt PDF access ──
  const rid = pay1.json.data.receipt.id;
  const pdf = await acc("GET", `/api/receipts/${rid}/pdf`);
  check("Receipt PDF downloads for finance staff", pdf.status === 200 && pdf.type.includes("pdf") && new TextDecoder().decode(pdf.bytes!.slice(0, 5)) === "%PDF-", pdf.status);
  const pdfHsr = await hsr("GET", `/api/receipts/${rid}/pdf`);
  check("Other branch cannot download the receipt", pdfHsr.status === 403, pdfHsr.status);
  const pdfParent = await parentUser("GET", `/api/receipts/${rid}/pdf`);
  check("An unrelated parent cannot download the receipt", pdfParent.status === 403, pdfParent.status);

  // ── Refunds ──
  const pid = pay1.json.data.id;
  const accRefund = await acc("POST", `/api/payments/${pid}/refunds`, { amount: "100", reason: "E2E" });
  check("Accountant cannot refund", accRefund.status === 403, accRefund);
  const refund = await rrn("POST", `/api/payments/${pid}/refunds`, { amount: "5000", reason: "E2E partial refund", method: "UPI" });
  check("Partial refund recorded", refund.status === 201, refund);
  view = (await acc("GET", `/api/enrolments/${e.id}`)).json.data;
  check(
    "Refund releases the latest instalment first",
    view.schedule.rows[1].paid === 0 && view.schedule.rows[0].paid === 700000 && view.schedule.rows[0].status === "PARTIAL",
    view.schedule.rows,
  );
  const overRefund = await rrn("POST", `/api/payments/${pid}/refunds`, { amount: "8000", reason: "E2E" });
  check("Refund above the remaining amount is rejected", overRefund.status === 422, overRefund);

  // ── Waiver ──
  const inst2 = view.schedule.rows[1].id;
  const bigWaive = await rrn("POST", `/api/installments/${inst2}/waive`, { amount: "10000", reason: "E2E" });
  check("Waiver above the balance is rejected", bigWaive.status === 422, bigWaive);
  const waive = await rrn("POST", `/api/installments/${inst2}/waive`, { amount: "999", reason: "E2E scholarship" });
  check("Waiver recorded", waive.status === 200, waive);
  view = (await acc("GET", `/api/enrolments/${e.id}`)).json.data;
  check("Balance = final fee − paid − waived", view.schedule.totals.outstanding === 1999900 - 700000 - 99900, view.schedule.totals);

  // ── Concurrency: two cashiers pay the full balance at once ──
  const [c1, c2] = await Promise.all([
    acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "12000", paymentMethod: "CASH", paymentDate: today }),
    rrn("POST", `/api/enrolments/${e.id}/payments`, { amount: "12000", paymentMethod: "CASH", paymentDate: today }),
  ]);
  check("Only one of two simultaneous full payments succeeds", [c1.status, c2.status].filter((s) => s === 201).length === 1, [c1.status, c2.status, c1.json.error, c2.json.error]);
  view = (await acc("GET", `/api/enrolments/${e.id}`)).json.data;
  check("Enrolment is fully settled", view.schedule.totals.outstanding === 0 && view.schedule.rows.every((r: { status: string }) => r.status === "PAID"), view.schedule);
  const extra = await acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "1", paymentMethod: "CASH", paymentDate: today });
  check("Nothing more can be paid", extra.status === 409, extra);
  const fin = await prisma.$queryRaw<{ outstanding: string; paid: string; waived: string }[]>`SELECT outstanding::text, paid::text, waived::text FROM enrolment_finance WHERE enrolment_id = ${e.id}::uuid`;
  check("enrolment_finance view agrees", fin[0]?.outstanding === "0.00" && fin[0]?.paid === "19000.00" && fin[0]?.waived === "999.00", fin);

  // ── Database guards ──
  await expectDbError("Payments cannot be deleted", () => prisma.payment.delete({ where: { id: pid } }), /cannot be deleted|foreign key/i);
  await expectDbError("Payment amount cannot be edited", () => prisma.payment.update({ where: { id: pid }, data: { amount: 1 } }), /cannot be changed/i);
  const refundRow = await prisma.paymentRefund.findFirstOrThrow({ where: { paymentId: pid } });
  await expectDbError("Refund records are immutable", () => prisma.paymentRefund.update({ where: { id: refundRow.id }, data: { reason: "x" } }), /immutable/i);
  await expectDbError(
    "Allocation beyond the instalment balance is blocked",
    () => prisma.paymentAllocation.create({ data: { paymentId: pid, installmentId: inst2, allocatedAmount: 1 } }),
    /exceeds/i,
  );

  // ── Status ──
  const cancel = await rrn("PATCH", `/api/enrolments/${e.id}`, { status: "CANCELLED", reason: "E2E test complete" });
  check("Enrolment cancelled with a reason", cancel.status === 200 && cancel.json.data?.status === "CANCELLED", cancel);
  const afterCancel = await acc("POST", `/api/enrolments/${e.id}/payments`, { amount: "1", paymentMethod: "CASH", paymentDate: today });
  check("Cancelled enrolment takes no payments", afterCancel.status === 409, afterCancel);

  // ── Retire the scheduled price so the catalogue is unchanged ──
  const sched = await prisma.coursePrice.findFirstOrThrow({ where: { id: newPrice.json.data.id } });
  await prisma.$transaction([
    prisma.coursePrice.update({ where: { id: sched.id }, data: { isActive: false } }),
    prisma.coursePrice.update({ where: { id: closed!.id }, data: { effectiveUntil: null } }),
  ]);
  const reopened = await prisma.coursePrice.findUniqueOrThrow({ where: { id: closed!.id } });
  check("Scheduled test price withdrawn; original price open again", reopened.effectiveUntil === null);

  console.log(`\n${failures === 0 ? "All checks passed" : `${failures} check(s) failed`}`);
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());
