import "server-only";
import { Prisma, type LeadStatus } from "@prisma/client";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { formatDateTime, istDayBounds, parseIstDateTime } from "@/lib/dates";
import { AuthorizationError, ConflictError, NotFoundError, assertId, parseOrThrow, ValidationError } from "@/lib/errors";
import { isAssignable, isInstructorAt } from "@/lib/options";
import { ADMISSION_MANAGERS, assertBranchAccess, branchScope, type CurrentUser } from "@/lib/permissions";
import { nextSequence, pad } from "@/lib/sequences";
import { activitySchema, demoOutcomeSchema, demoScheduleSchema, leadSchema, statusSchema } from "@/lib/validation/lead";
import { CLOSED_LEAD_STATUSES, DEMO_OUTCOMES, LEAD_STATUS_LABELS, OPEN_LEAD_STATUSES } from "./constants";

type Tx = Prisma.TransactionClient;
export const PAGE_SIZE = 20;

// ───────────────────────── Queries ─────────────────────────

export type LeadView = "open" | "followups" | "closed" | "all";

export function leadScopeWhere(user: CurrentUser): Prisma.LeadWhereInput {
  const scope = branchScope(user, ADMISSION_MANAGERS);
  return scope === "ALL" ? { organizationId: user.organizationId } : { branchId: { in: scope } };
}

export async function listLeads(
  user: CurrentUser,
  f: { q?: string; status?: LeadStatus; branchId?: string; view?: LeadView; page?: number },
) {
  const where: Prisma.LeadWhereInput = { AND: [leadScopeWhere(user)] };
  const and = where.AND as Prisma.LeadWhereInput[];
  if (f.branchId) and.push({ branchId: f.branchId });
  if (f.status) and.push({ status: f.status });
  if (f.view === "open") and.push({ status: { in: OPEN_LEAD_STATUSES } });
  if (f.view === "closed") and.push({ status: { in: CLOSED_LEAD_STATUSES } });
  if (f.view === "followups") and.push({ status: { in: OPEN_LEAD_STATUSES }, nextFollowUpAt: { lte: istDayBounds().end } });
  if (f.q) {
    const q = f.q.trim();
    const digits = q.replace(/\D/g, "");
    and.push({
      OR: [
        { studentName: { contains: q, mode: "insensitive" } },
        { parentName: { contains: q, mode: "insensitive" } },
        { leadNumber: { contains: q, mode: "insensitive" } },
        ...(digits.length >= 4 ? [{ parentPhone: { contains: digits } }] : []),
      ],
    });
  }
  const page = f.page ?? 1;
  const [total, leads] = await Promise.all([
    prisma.lead.count({ where }),
    prisma.lead.findMany({
      where,
      orderBy:
        f.view === "followups" ? [{ nextFollowUpAt: "asc" }] : [{ createdAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        branch: { select: { branchName: true, branchCode: true } },
        assignee: { select: { fullName: true } },
        gradeGroup: { select: { name: true } },
      },
    }),
  ]);
  return { total, leads, page, pageSize: PAGE_SIZE };
}

/** Counts by status, follow-ups due, and demo conversion (converted / leads with a completed demo). */
export async function leadStats(user: CurrentUser, branchId?: string) {
  const base: Prisma.LeadWhereInput = { AND: [leadScopeWhere(user), branchId ? { branchId } : {}] };
  const [byStatus, followUpsDue, demoLeads, demoConverted] = await Promise.all([
    prisma.lead.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.lead.count({ where: { AND: [base, { status: { in: OPEN_LEAD_STATUSES }, nextFollowUpAt: { lte: istDayBounds().end } }] } }),
    prisma.lead.count({ where: { AND: [base, { demoSessions: { some: { status: "COMPLETED" } } }] } }),
    prisma.lead.count({ where: { AND: [base, { status: "CONVERTED", demoSessions: { some: { status: "COMPLETED" } } }] } }),
  ]);
  const counts = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all])) as Partial<Record<LeadStatus, number>>;
  return {
    counts,
    open: OPEN_LEAD_STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0),
    followUpsDue,
    demoLeads,
    demoConverted,
    conversionRate: demoLeads ? Math.round((demoConverted / demoLeads) * 1000) / 10 : null,
  };
}

export async function getLead(user: CurrentUser, id: string) {
  assertId(id);
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      branch: { select: { id: true, branchName: true, branchCode: true } },
      assignee: { select: { id: true, fullName: true } },
      gradeGroup: { select: { id: true, name: true } },
      interestedCourse: { select: { id: true, courseName: true } },
      convertedStudent: { select: { id: true, fullName: true, studentCode: true } },
      activities: { orderBy: { activityDate: "desc" }, include: { creator: { select: { fullName: true } } } },
      demoSessions: { orderBy: { scheduledAt: "desc" }, include: { instructor: { select: { fullName: true } } } },
    },
  });
  if (!lead || lead.organizationId !== user.organizationId) throw new NotFoundError("Enquiry not found");
  await assertBranchAccess(user, lead.branchId, ADMISSION_MANAGERS);
  return lead;
}

/** Loads a lead for a write, locking the row so concurrent changes serialize. */
async function lockLead(tx: Tx, user: CurrentUser, id: string) {
  assertId(id);
  await tx.$queryRaw`SELECT id FROM leads WHERE id = ${id}::uuid FOR UPDATE`;
  const lead = await tx.lead.findUnique({ where: { id } });
  if (!lead || lead.organizationId !== user.organizationId) throw new NotFoundError("Enquiry not found");
  await assertBranchAccess(user, lead.branchId, ADMISSION_MANAGERS);
  return lead;
}

function assertOpen(lead: { status: LeadStatus }) {
  if (lead.status === "CONVERTED") throw new ConflictError("This enquiry has already been converted to a student");
}

// ───────────────────────── Create & edit ─────────────────────────

export type DuplicateLead = { id: string; leadNumber: string; studentName: string; status: LeadStatus; branchName: string };

async function validateReferences(user: CurrentUser, data: { branchId: string; gradeGroupId?: string; interestedCourseId?: string; assignedTo?: string }) {
  const errors: Record<string, string[]> = {};
  if (data.gradeGroupId && !(await prisma.gradeGroup.findUnique({ where: { id: data.gradeGroupId }, select: { id: true } })))
    errors.gradeGroupId = ["Unknown grade group"];
  if (data.interestedCourseId) {
    const c = await prisma.course.findFirst({ where: { id: data.interestedCourseId, organizationId: user.organizationId }, select: { id: true } });
    if (!c) errors.interestedCourseId = ["Unknown course"];
  }
  if (data.assignedTo && !(await isAssignable(user.organizationId, data.assignedTo, data.branchId)))
    errors.assignedTo = ["This staff member does not work at the selected branch"];
  if (Object.keys(errors).length) throw new ValidationError(errors);
}

export async function createLead(user: CurrentUser, input: unknown) {
  const data = parseOrThrow(leadSchema, input);
  await assertBranchAccess(user, data.branchId, ADMISSION_MANAGERS);
  await validateReferences(user, data);

  if (!data.allowDuplicate) {
    const dupes = await prisma.lead.findMany({
      where: { AND: [leadScopeWhere(user), { parentPhone: data.parentPhone, status: { in: OPEN_LEAD_STATUSES } }] },
      select: { id: true, leadNumber: true, studentName: true, status: true, branch: { select: { branchName: true } } },
      take: 5,
    });
    if (dupes.length) {
      throw new ConflictError("An open enquiry already exists for this phone number", {
        kind: "duplicate-leads",
        items: dupes.map((d) => ({ id: d.id, leadNumber: d.leadNumber, studentName: d.studentName, status: d.status, branchName: d.branch.branchName })),
      });
    }
  }

  const { allowDuplicate: _ignored, nextFollowUpAt, ...fields } = data;
  void _ignored;
  return transaction(async (tx) => {
    const branch = await tx.branch.findUniqueOrThrow({ where: { id: data.branchId }, select: { branchCode: true } });
    const leadNumber = `ENQ-${branch.branchCode}-${pad(await nextSequence(tx, `lead:${data.branchId}`), 5)}`;
    const lead = await tx.lead.create({
      data: {
        ...fields,
        organizationId: user.organizationId,
        leadNumber,
        nextFollowUpAt: nextFollowUpAt ? parseIstDateTime(nextFollowUpAt) : null,
      },
    });
    await tx.leadActivity.create({ data: { leadId: lead.id, activityType: "CREATED", description: data.source ? `Source: ${data.source}` : null, createdBy: user.id } });
    await writeAudit(tx, { userId: user.id, branchId: lead.branchId, entityType: "lead", entityId: lead.id, action: "CREATE", newValues: { leadNumber, ...fields } });
    return { id: lead.id, leadNumber };
  });
}

export async function updateLead(user: CurrentUser, id: string, input: unknown) {
  const data = parseOrThrow(leadSchema, input);
  await validateReferences(user, data);
  return transaction(async (tx) => {
    const lead = await lockLead(tx, user, id);
    assertOpen(lead);
    if (data.branchId !== lead.branchId) await assertBranchAccess(user, data.branchId, ADMISSION_MANAGERS);

    // Optional fields cleared in the form become NULL.
    const next = {
      branchId: data.branchId,
      studentName: data.studentName,
      parentName: data.parentName,
      parentPhone: data.parentPhone,
      parentEmail: data.parentEmail ?? null,
      schoolName: data.schoolName ?? null,
      gradeGroupId: data.gradeGroupId ?? null,
      interestedCourseId: data.interestedCourseId ?? null,
      source: data.source ?? null,
      assignedTo: data.assignedTo ?? null,
      notes: data.notes ?? null,
      nextFollowUpAt: data.nextFollowUpAt ? parseIstDateTime(data.nextFollowUpAt) : null,
    };
    await tx.lead.update({ where: { id }, data: next });
    await tx.leadActivity.create({ data: { leadId: id, activityType: "UPDATED", createdBy: user.id } });
    await writeAudit(tx, {
      userId: user.id,
      branchId: data.branchId,
      entityType: "lead",
      entityId: id,
      action: "UPDATE",
      oldValues: toJson(pick(lead, Object.keys(next))),
      newValues: toJson(next),
    });
    return { id };
  });
}

function pick(obj: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(keys.map((k) => [k, obj[k] ?? null]));
}

/** Dates become ISO strings so the values fit a JSON column. */
export function toJson(v: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(v));
}

// ───────────────────────── Timeline & status ─────────────────────────

export async function addActivity(user: CurrentUser, leadId: string, input: unknown) {
  const data = parseOrThrow(activitySchema, input);
  return transaction(async (tx) => {
    const lead = await lockLead(tx, user, leadId);
    const followUp = data.nextFollowUpAt ? parseIstDateTime(data.nextFollowUpAt) : undefined;
    // Contacting a new enquiry moves it to CONTACTED.
    const contacted = data.activityType !== "NOTE" && lead.status === "NEW";
    await tx.leadActivity.create({ data: { leadId, activityType: data.activityType, description: data.description, createdBy: user.id } });
    if (contacted || followUp) {
      await tx.lead.update({
        where: { id: leadId },
        data: { ...(contacted ? { status: "CONTACTED" } : {}), ...(followUp && lead.status !== "CONVERTED" ? { nextFollowUpAt: followUp } : {}) },
      });
    }
    if (followUp && lead.status !== "CONVERTED") {
      await tx.leadActivity.create({ data: { leadId, activityType: "FOLLOW_UP_SET", description: formatDateTime(followUp), createdBy: user.id } });
    }
  });
}

export async function changeLeadStatus(user: CurrentUser, leadId: string, input: unknown) {
  const data = parseOrThrow(statusSchema, input);
  return transaction(async (tx) => {
    const lead = await lockLead(tx, user, leadId);
    assertOpen(lead);
    const closed = CLOSED_LEAD_STATUSES.includes(data.status);
    const nextFollowUpAt = closed ? null : data.nextFollowUpAt ? parseIstDateTime(data.nextFollowUpAt) : lead.nextFollowUpAt;
    await tx.lead.update({ where: { id: leadId }, data: { status: data.status, nextFollowUpAt } });
    await tx.leadActivity.create({
      data: { leadId, activityType: "STATUS_CHANGE", description: `${LEAD_STATUS_LABELS[lead.status]} → ${LEAD_STATUS_LABELS[data.status]}${data.reason ? ` · ${data.reason}` : ""}`, createdBy: user.id },
    });
    await writeAudit(tx, {
      userId: user.id, branchId: lead.branchId, entityType: "lead", entityId: leadId, action: "STATUS_CHANGE",
      oldValues: { status: lead.status }, newValues: { status: data.status }, reason: data.reason,
    });
  });
}

// ───────────────────────── Demo classes ─────────────────────────

export async function scheduleDemo(user: CurrentUser, leadId: string, input: unknown) {
  const data = parseOrThrow(demoScheduleSchema, input);
  const scheduledAt = parseIstDateTime(data.scheduledAt);
  return transaction(async (tx) => {
    const lead = await lockLead(tx, user, leadId);
    assertOpen(lead);
    if (data.instructorId && !(await isInstructorAt(data.instructorId, lead.branchId)))
      throw new ValidationError({ instructorId: ["This instructor does not teach at the enquiry's branch"] });

    // Scheduling again replaces any demo that is still pending.
    const pending = await tx.demoSession.findMany({ where: { leadId, status: "SCHEDULED" }, select: { id: true } });
    if (pending.length) await tx.demoSession.updateMany({ where: { id: { in: pending.map((p) => p.id) } }, data: { status: "RESCHEDULED" } });

    const demo = await tx.demoSession.create({
      data: { leadId, branchId: lead.branchId, instructorId: data.instructorId ?? null, scheduledAt, durationMinutes: data.durationMinutes },
    });
    await tx.lead.update({ where: { id: leadId }, data: { status: "DEMO_SCHEDULED", nextFollowUpAt: null } });
    await tx.leadActivity.create({
      data: { leadId, activityType: pending.length ? "DEMO_RESCHEDULED" : "DEMO_SCHEDULED", description: `${formatDateTime(scheduledAt)} · ${data.durationMinutes} min`, createdBy: user.id },
    });
    return { id: demo.id };
  });
}

export async function recordDemoOutcome(user: CurrentUser, demoId: string, input: unknown) {
  assertId(demoId);
  const data = parseOrThrow(demoOutcomeSchema, input);
  return transaction(async (tx) => {
    const demo = await tx.demoSession.findUnique({ where: { id: demoId }, select: { leadId: true, status: true } });
    if (!demo) throw new NotFoundError("Demo not found");
    const lead = await lockLead(tx, user, demo.leadId);
    if (demo.status !== "SCHEDULED") throw new ConflictError("This demo has already been closed");

    await tx.demoSession.update({
      where: { id: demoId },
      data: { status: data.status, outcome: data.status === "COMPLETED" ? data.outcome : null, feedback: data.feedback ?? null },
    });

    if (lead.status !== "CONVERTED") {
      let status: LeadStatus = lead.status;
      let nextFollowUpAt: Date | null = lead.nextFollowUpAt;
      if (data.status === "CANCELLED") status = "CONTACTED";
      else if (data.outcome === "INTERESTED") status = "DEMO_COMPLETED";
      else if (data.outcome === "FOLLOW_UP") {
        status = "FOLLOW_UP";
        nextFollowUpAt = parseIstDateTime(data.nextFollowUpAt!);
      } else if (data.outcome === "NOT_INTERESTED") {
        status = "NOT_INTERESTED";
        nextFollowUpAt = null;
      }
      await tx.lead.update({ where: { id: lead.id }, data: { status, nextFollowUpAt } });
    }
    await tx.leadActivity.create({
      data: {
        leadId: lead.id,
        activityType: data.status === "COMPLETED" ? "DEMO_COMPLETED" : "DEMO_CANCELLED",
        description: [data.outcome && DEMO_OUTCOMES[data.outcome], data.feedback].filter(Boolean).join(" · ") || null,
        createdBy: user.id,
      },
    });
  });
}

export async function listDemos(
  user: CurrentUser,
  f: { view?: "upcoming" | "pending" | "completed" | "all"; branchId?: string; page?: number },
) {
  const scope = branchScope(user, ADMISSION_MANAGERS);
  const { start } = istDayBounds();
  const where: Prisma.DemoSessionWhereInput = {
    AND: [
      scope === "ALL" ? { branch: { organizationId: user.organizationId } } : { branchId: { in: scope } },
      f.branchId ? { branchId: f.branchId } : {},
      f.view === "upcoming" ? { status: "SCHEDULED", scheduledAt: { gte: start } } : {},
      f.view === "pending" ? { status: "SCHEDULED", scheduledAt: { lt: new Date() } } : {},
      f.view === "completed" ? { status: "COMPLETED" } : {},
    ],
  };
  const page = f.page ?? 1;
  const [total, demos] = await Promise.all([
    prisma.demoSession.count({ where }),
    prisma.demoSession.findMany({
      where,
      orderBy: { scheduledAt: f.view === "upcoming" ? "asc" : "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        branch: { select: { branchName: true } },
        instructor: { select: { fullName: true } },
        lead: { select: { id: true, leadNumber: true, studentName: true, parentName: true, parentPhone: true } },
      },
    }),
  ]);
  return { total, demos, page, pageSize: PAGE_SIZE };
}

export function ensureLeadAccess(user: CurrentUser) {
  const scope = branchScope(user, ADMISSION_MANAGERS);
  if (scope !== "ALL" && scope.length === 0) throw new AuthorizationError("Enquiries are managed by branch admins");
}
