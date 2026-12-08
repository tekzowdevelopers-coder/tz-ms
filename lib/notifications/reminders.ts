import "server-only";
import { prisma } from "@/lib/database/prisma";
import { formatDate, istDayBounds, parseDateOnly, todayIst } from "@/lib/dates";
import { summarizeInstallments } from "@/lib/billing/service";
import { formatInr } from "@/lib/money";
import { addDays } from "@/lib/billing/schedule";
import { notify, parentUsersOf, usersWithRole } from "./service";

/**
 * Daily reminder job. Safe to run repeatedly: every notification carries a dedupe key,
 * so re-runs (or overlapping cron invocations) never create duplicates.
 */
export async function runDailyReminders(now = new Date()) {
  const today = todayIst();
  const todayDate = parseDateOnly(today);
  const counts = { feeDue: 0, feeOverdue: 0, attendance: 0, followUps: 0, demos: 0 };

  // 1. Fees due in the next 3 days, and overdue fees (re-reminded once a week).
  const insts = await prisma.installment.findMany({
    where: {
      status: { in: ["PENDING", "PARTIAL"] },
      dueDate: { lte: addDays(todayDate, 3) },
      enrolment: { status: { in: ["ACTIVE", "ON_HOLD"] } },
    },
    include: {
      allocations: { include: { payment: { select: { status: true } } } },
      enrolment: { select: { id: true, branchId: true, studentId: true, enrolmentNumber: true, student: { select: { fullName: true } } } },
    },
  });
  for (const i of insts) {
    const row = summarizeInstallments([i], today).rows[0];
    if (row.outstanding <= 0) continue;
    const e = i.enrolment;
    const due = i.dueDate.toISOString().slice(0, 10);
    const staff = await usersWithRole(prisma, e.branchId, ["BRANCH_ADMIN", "ACCOUNTANT"]);
    const parents = await parentUsersOf(prisma, e.studentId, true);
    if (due >= today) {
      counts.feeDue += await notify(prisma, {
        userIds: staff, branchId: e.branchId, type: "FEE_DUE", link: `/admin/enrolments/${e.id}`,
        title: `Fee due ${due === today ? "today" : formatDate(i.dueDate)}: ${e.student.fullName}`,
        message: `Instalment ${i.installmentNumber} of ${e.enrolmentNumber} — ${formatInr(row.outstanding)} due on ${formatDate(i.dueDate)}.`,
        dedupeKey: `fee-due:${i.id}:${due}`,
      });
      counts.feeDue += await notify(prisma, {
        userIds: parents, branchId: e.branchId, type: "FEE_DUE", link: "/parent/fees",
        title: `Fee reminder for ${e.student.fullName}`,
        message: `${formatInr(row.outstanding)} is due on ${formatDate(i.dueDate)}. Thank you for paying on time!`,
        dedupeKey: `fee-due:${i.id}:${due}`,
      });
    } else {
      const daysLate = Math.round((todayDate.getTime() - i.dueDate.getTime()) / 86_400_000);
      const week = Math.floor((daysLate - 1) / 7);
      const base = {
        branchId: e.branchId, type: "FEE_OVERDUE", title: `Fee overdue: ${e.student.fullName}`,
        message: `Instalment ${i.installmentNumber} (${formatInr(row.outstanding)}) was due on ${formatDate(i.dueDate)} — ${daysLate} day${daysLate === 1 ? "" : "s"} ago.`,
        dedupeKey: `fee-overdue:${i.id}:w${week}`,
      };
      counts.feeOverdue += await notify(prisma, { ...base, userIds: staff, link: `/admin/enrolments/${e.id}` });
      counts.feeOverdue += await notify(prisma, { ...base, userIds: parents, link: "/parent/fees" });
    }
  }

  // 2. Classes held yesterday (or earlier) without attendance.
  const unmarked = await prisma.classSession.findMany({
    where: { status: "SCHEDULED", sessionDate: { lt: todayDate, gte: addDays(todayDate, -7) } },
    include: { batch: { select: { batchName: true } }, instructor: { select: { userId: true } } },
  });
  for (const s of unmarked) {
    const admins = await usersWithRole(prisma, s.branchId, ["BRANCH_ADMIN"]);
    counts.attendance += await notify(prisma, {
      userIds: s.instructor ? [s.instructor.userId] : admins, branchId: s.branchId, type: "ATTENDANCE_PENDING",
      link: s.instructor ? `/instructor/sessions/${s.id}` : `/admin/sessions/${s.id}`,
      title: `Mark attendance: ${s.batch.batchName}`,
      message: `Class ${s.sessionNumber} on ${formatDate(s.sessionDate)} has no attendance yet.`,
      dedupeKey: `attendance:${s.id}`,
    });
  }

  // 3. Enquiry follow-ups due today.
  const { start, end } = istDayBounds(today);
  const followUps = await prisma.lead.findMany({
    where: { nextFollowUpAt: { gte: start, lte: end }, assignedTo: { not: null }, status: { notIn: ["CONVERTED", "NOT_INTERESTED", "LOST"] } },
    select: { id: true, branchId: true, assignedTo: true, studentName: true, parentName: true, leadNumber: true },
  });
  for (const l of followUps) {
    counts.followUps += await notify(prisma, {
      userIds: [l.assignedTo!], branchId: l.branchId, type: "FOLLOW_UP", link: `/admin/enquiries/${l.id}`,
      title: `Follow up today: ${l.studentName}`, message: `${l.leadNumber} — call ${l.parentName}.`,
      dedupeKey: `follow-up:${l.id}:${today}`,
    });
  }

  // 4. Demo classes tomorrow, for the assigned instructor.
  const tomorrow = istDayBounds(addDays(todayDate, 1).toISOString().slice(0, 10));
  const demos = await prisma.demoSession.findMany({
    where: { status: "SCHEDULED", scheduledAt: { gte: tomorrow.start, lte: tomorrow.end }, instructorId: { not: null } },
    include: { lead: { select: { studentName: true } } },
  });
  for (const d of demos) {
    counts.demos += await notify(prisma, {
      userIds: [d.instructorId!], branchId: d.branchId, type: "DEMO_TOMORROW", link: "/instructor/dashboard",
      title: `Demo class tomorrow: ${d.lead.studentName}`,
      message: `Scheduled for ${new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" }).format(d.scheduledAt)}.`,
      dedupeKey: `demo:${d.id}`,
    });
  }

  return { ranAt: now.toISOString(), date: today, created: counts };
}
