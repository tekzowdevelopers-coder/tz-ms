/**
 * Checks the database business rules from migration 0002 against a live database.
 * Every scenario runs in a transaction that is rolled back, so no data is left behind.
 *   npx tsx prisma/verify-rules.ts
 */
import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
const ROLLBACK = new Error("rollback");
let failures = 0;

type Tx = Prisma.TransactionClient;

async function scenario(name: string, expectError: RegExp | null, body: (tx: Tx, f: Fixture) => Promise<void>) {
  let error: unknown = null;
  try {
    await prisma.$transaction(
      async (tx) => {
        const f = await fixture(tx);
        await body(tx, f);
        // Fire deferred constraint triggers before rolling back.
        await tx.$executeRawUnsafe("SET CONSTRAINTS ALL IMMEDIATE");
        throw ROLLBACK;
      },
      { timeout: 60_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (e !== ROLLBACK) error = e;
  }
  const msg = error instanceof Error ? error.message : String(error ?? "");
  const pass = expectError ? expectError.test(msg) : error === null;
  if (!pass) failures++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${!pass ? `\n      got: ${msg.split("\n").slice(-2).join(" ").slice(0, 300) || "no error"}` : ""}`);
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function fixture(tx: Tx) {
  const org = await tx.organization.findFirstOrThrow({ where: { name: "Tekzow STEMHub" } });
  const rrn = await tx.branch.findFirstOrThrow({ where: { organizationId: org.id, branchCode: "RRN" } });
  const hsr = await tx.branch.findFirstOrThrow({ where: { organizationId: org.id, branchCode: "HSR" } });
  const pkg = await tx.coursePackage.findFirstOrThrow({ where: { packageName: "Robotics 6 Months" } });
  const grade = await tx.gradeGroup.findFirstOrThrow({ where: { name: "Grades 4–6" } });
  const student = await tx.student.create({
    data: { organizationId: org.id, branchId: rrn.id, studentCode: "TEST-0001", fullName: "Test Student" },
  });
  const enrolment = await tx.enrolment.create({
    data: {
      studentId: student.id, branchId: rrn.id, packageId: pkg.id, gradeGroupId: grade.id,
      enrolmentNumber: "TEST-ENR-1", startDate: new Date("2026-01-01"), expectedEndDate: new Date("2026-06-30"),
      courseFee: 10000, discountAmount: 0, finalFee: 10000,
    },
  });
  return { org, rrn, hsr, pkg, grade, student, enrolment };
}

async function instalments(tx: Tx, enrolmentId: string, amounts: number[]) {
  const created = [];
  for (const [i, amountDue] of amounts.entries()) {
    created.push(await tx.installment.create({
      data: { enrolmentId, installmentNumber: i + 1, dueDate: new Date(`2026-0${2 * i + 1}-01`), amountDue },
    }));
  }
  return created;
}

async function payment(tx: Tx, f: Fixture, amount: number, status: "SUCCESS" | "FAILED" = "SUCCESS") {
  return tx.payment.create({
    data: { enrolmentId: f.enrolment.id, branchId: f.rrn.id, paymentNumber: `TEST-P-${Math.random()}`, amount, paymentMethod: "UPI", status },
  });
}

async function main() {
  await scenario("Valid enrolment with equal instalments", null, async (tx, f) => {
    await instalments(tx, f.enrolment.id, [5000, 5000]);
  });

  await scenario("Instalments not summing to final fee are rejected", /does not equal final fee/, async (tx, f) => {
    await instalments(tx, f.enrolment.id, [5000, 4000]);
  });

  await scenario("final_fee must equal course_fee - discount", /enrolment_final_fee_formula/, async (tx, f) => {
    await tx.enrolment.update({ where: { id: f.enrolment.id }, data: { discountAmount: 1000 } });
  });

  await scenario("Partial payment allocation (2,000 of 5,000)", null, async (tx, f) => {
    const [i1] = await instalments(tx, f.enrolment.id, [5000, 5000]);
    const p = await payment(tx, f, 2000);
    await tx.paymentAllocation.create({ data: { paymentId: p.id, installmentId: i1.id, allocatedAmount: 2000 } });
  });

  await scenario("One payment settling two instalments", null, async (tx, f) => {
    const [i1, i2] = await instalments(tx, f.enrolment.id, [5000, 5000]);
    const p = await payment(tx, f, 7000);
    await tx.paymentAllocation.create({ data: { paymentId: p.id, installmentId: i1.id, allocatedAmount: 5000 } });
    await tx.paymentAllocation.create({ data: { paymentId: p.id, installmentId: i2.id, allocatedAmount: 2000 } });
  });

  await scenario("Allocating more than the payment is rejected", /exceeds available payment/, async (tx, f) => {
    const [i1] = await instalments(tx, f.enrolment.id, [5000, 5000]);
    const p = await payment(tx, f, 2000);
    await tx.paymentAllocation.create({ data: { paymentId: p.id, installmentId: i1.id, allocatedAmount: 3000 } });
  });

  await scenario("Allocating more than the instalment balance is rejected", /exceeds outstanding instalment/, async (tx, f) => {
    const [i1] = await instalments(tx, f.enrolment.id, [5000, 5000]);
    const p1 = await payment(tx, f, 4000);
    const p2 = await payment(tx, f, 4000);
    await tx.paymentAllocation.create({ data: { paymentId: p1.id, installmentId: i1.id, allocatedAmount: 4000 } });
    await tx.paymentAllocation.create({ data: { paymentId: p2.id, installmentId: i1.id, allocatedAmount: 4000 } });
  });

  await scenario("Failed payments cannot be allocated", /Only successful payments/, async (tx, f) => {
    const [i1] = await instalments(tx, f.enrolment.id, [5000, 5000]);
    const p = await payment(tx, f, 2000, "FAILED");
    await tx.paymentAllocation.create({ data: { paymentId: p.id, installmentId: i1.id, allocatedAmount: 2000 } });
  });

  await scenario("Payment recorded in another branch is rejected", /payments_enrolment_id_branch_id_fkey|Foreign key/i, async (tx, f) => {
    await tx.payment.create({
      data: { enrolmentId: f.enrolment.id, branchId: f.hsr.id, paymentNumber: "TEST-X", amount: 100, paymentMethod: "CASH" },
    });
  });

  await scenario("Receipts cannot be modified", /Receipts are immutable/, async (tx, f) => {
    const p = await payment(tx, f, 1000);
    const r = await tx.receipt.create({ data: { paymentId: p.id, receiptNumber: "TEST-R-1" } });
    await tx.receipt.update({ where: { id: r.id }, data: { receiptNumber: "TEST-R-2" } });
  });

  await scenario("Batch in another branch is rejected", /different branches/, async (tx, f) => {
    const course = await tx.course.findFirstOrThrow({ where: { courseName: "Robotics" } });
    const batch = await tx.batch.create({
      data: { branchId: f.hsr.id, courseId: course.id, batchName: "TEST Hosur", startDate: new Date("2026-01-01") },
    });
    await tx.batchStudent.create({ data: { batchId: batch.id, studentId: f.student.id, enrolmentId: f.enrolment.id } });
  });

  await scenario("Progress counts only PRESENT in COMPLETED classes", null, async (tx, f) => {
    const course = await tx.course.findFirstOrThrow({ where: { courseName: "Robotics" } });
    const batch = await tx.batch.create({
      data: { branchId: f.rrn.id, courseId: course.id, batchName: "TEST RRN", startDate: new Date("2026-01-01") },
    });
    await tx.batchStudent.create({ data: { batchId: batch.id, studentId: f.student.id, enrolmentId: f.enrolment.id } });
    const plan: [string, "PRESENT" | "ABSENT"][] = [
      ["COMPLETED", "PRESENT"], ["COMPLETED", "PRESENT"], ["COMPLETED", "ABSENT"], ["SCHEDULED", "PRESENT"],
    ];
    for (const [n, [sessionStatus, att]] of plan.entries()) {
      const cs = await tx.classSession.create({
        data: { branchId: f.rrn.id, batchId: batch.id, sessionNumber: n + 1, sessionDate: new Date("2026-01-05"), status: sessionStatus as "COMPLETED" },
      });
      await tx.sessionAttendance.create({
        data: { classSessionId: cs.id, studentId: f.student.id, enrolmentId: f.enrolment.id, attendance: att },
      });
    }
    const [row] = await tx.$queryRaw<{ completed_sessions: bigint; remaining_sessions: bigint; progress_percentage: string; learning_hours: string }[]>`
      SELECT completed_sessions, remaining_sessions, progress_percentage, learning_hours
      FROM enrolment_progress WHERE enrolment_id = ${f.enrolment.id}::uuid`;
    const got = `${row.completed_sessions}/${row.remaining_sessions}/${Number(row.progress_percentage)}/${Number(row.learning_hours)}`;
    if (got !== "2/48/4/3") throw new Error(`expected 2/48/4/3 (completed/remaining/%/hours), got ${got}`);
  });

  await scenario("Attendance for a student not in the batch is rejected", /not a member of this batch/, async (tx, f) => {
    const course = await tx.course.findFirstOrThrow({ where: { courseName: "Robotics" } });
    const batch = await tx.batch.create({
      data: { branchId: f.rrn.id, courseId: course.id, batchName: "TEST RRN 2", startDate: new Date("2026-01-01") },
    });
    const cs = await tx.classSession.create({
      data: { branchId: f.rrn.id, batchId: batch.id, sessionNumber: 1, sessionDate: new Date("2026-01-05") },
    });
    await tx.sessionAttendance.create({
      data: { classSessionId: cs.id, studentId: f.student.id, enrolmentId: f.enrolment.id, attendance: "PRESENT" },
    });
  });

  console.log(failures ? `\n${failures} scenario(s) failed` : "\nAll scenarios passed");
  process.exitCode = failures ? 1 : 0;
}

main().finally(() => prisma.$disconnect());
