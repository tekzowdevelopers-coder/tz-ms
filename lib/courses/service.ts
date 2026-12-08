import "server-only";
import { z } from "zod";
import { prisma, transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { formatDate, parseDateOnly, todayIst } from "@/lib/dates";
import { AuthorizationError, ConflictError, NotFoundError, assertId, parseOrThrow } from "@/lib/errors";
import { paiseToInput, parseRupees, toDecimal, toPaise } from "@/lib/money";
import { branchScope, type CurrentUser } from "@/lib/permissions";
import { checkbox, optText, reqText } from "@/lib/validation/common";
import { addDays } from "@/lib/billing/schedule";

/** Courses, packages and prices are organisation-wide settings owned by the Super Admin. */
export function canManageCatalogue(user: CurrentUser) {
  return user.isSuperAdmin;
}
function requireCatalogue(user: CurrentUser) {
  if (!canManageCatalogue(user)) throw new AuthorizationError("Only a Super Admin can change courses and pricing");
}

const int = (label: string, min: number, max: number) =>
  z.coerce.number({ error: `${label} must be a number` }).int(`${label} must be a whole number`).min(min, `${label} must be at least ${min}`).max(max, `${label} is too large`);

const courseSchema = z.object({
  courseName: reqText(120, "Course name"),
  description: optText(2000),
  isActive: checkbox,
});

const packageSchema = z.object({
  packageName: reqText(100, "Package name"),
  durationMonths: int("Duration", 1, 60),
  totalSessions: int("Sessions", 1, 1000),
  sessionDurationMinutes: int("Session length", 15, 600),
  dueMonths: z
    .string()
    .trim()
    .transform((s) => (s === "" ? [1] : s.split(/[,\s]+/).filter(Boolean).map(Number)))
    .pipe(z.array(z.number().int("Use whole month numbers").min(1, "Months start at 1")).min(1).max(24)),
  isActive: checkbox,
});

const priceSchema = z.object({
  branchId: z.uuid("Choose a branch"),
  packageId: z.uuid("Choose a package"),
  gradeGroupId: z.uuid("Choose a grade group"),
  feeAmount: z.string().transform(parseRupees).pipe(z.number({ error: "Enter a valid amount" }).min(0, "Enter a valid amount")),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a start date"),
});

// ───────────────────────── Queries ─────────────────────────

export async function listCourses(user: CurrentUser) {
  return prisma.course.findMany({
    where: { organizationId: user.organizationId },
    orderBy: [{ isActive: "desc" }, { courseName: "asc" }],
    include: {
      packages: {
        orderBy: [{ isActive: "desc" }, { durationMonths: "asc" }],
        include: { installmentRules: { orderBy: { installmentNumber: "asc" } }, _count: { select: { enrolments: true } } },
      },
      _count: { select: { batches: true } },
    },
  });
}

export async function getCourse(user: CurrentUser, id: string) {
  assertId(id);
  const course = await prisma.course.findFirst({
    where: { id, organizationId: user.organizationId },
    include: {
      packages: {
        orderBy: [{ isActive: "desc" }, { durationMonths: "asc" }],
        include: {
          installmentRules: { orderBy: { installmentNumber: "asc" } },
          _count: { select: { enrolments: true } },
        },
      },
    },
  });
  if (!course) throw new NotFoundError("Course not found");
  return course;
}

/** Price history for a course, limited to branches the user can see. */
export async function coursePrices(user: CurrentUser, courseId: string) {
  const scope = branchScope(user);
  return prisma.coursePrice.findMany({
    where: {
      package: { courseId },
      branch: { organizationId: user.organizationId },
      ...(scope === "ALL" ? {} : { branchId: { in: scope } }),
    },
    orderBy: [{ effectiveFrom: "desc" }],
    include: {
      branch: { select: { branchName: true, branchCode: true } },
      package: { select: { packageName: true } },
      gradeGroup: { select: { name: true, minimumGrade: true } },
    },
  });
}

/** The price in force on `date` for a branch/package/grade group, or null. */
export async function findPrice(
  db: Pick<typeof prisma, "coursePrice">,
  branchId: string,
  packageId: string,
  gradeGroupId: string,
  date: Date,
) {
  return db.coursePrice.findFirst({
    where: {
      branchId,
      packageId,
      gradeGroupId,
      isActive: true,
      effectiveFrom: { lte: date },
      OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: date } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

/** All active price rows for a branch (for the enrolment form's live fee preview). */
export async function branchPriceBook(branchId: string) {
  const rows = await prisma.coursePrice.findMany({
    where: { branchId, isActive: true, package: { isActive: true, course: { isActive: true } } },
    select: { packageId: true, gradeGroupId: true, feeAmount: true, effectiveFrom: true, effectiveUntil: true },
  });
  return rows.map((r) => ({
    packageId: r.packageId,
    gradeGroupId: r.gradeGroupId,
    fee: toPaise(r.feeAmount),
    from: r.effectiveFrom.toISOString().slice(0, 10),
    until: r.effectiveUntil ? r.effectiveUntil.toISOString().slice(0, 10) : null,
  }));
}

export async function packageCatalogue(user: CurrentUser) {
  const packages = await prisma.coursePackage.findMany({
    where: { isActive: true, course: { organizationId: user.organizationId, isActive: true } },
    orderBy: [{ course: { courseName: "asc" } }, { durationMonths: "asc" }],
    include: { course: { select: { courseName: true } }, installmentRules: { orderBy: { installmentNumber: "asc" } } },
  });
  return packages.map((p) => ({
    id: p.id,
    label: `${p.course.courseName} — ${p.packageName}`,
    durationMonths: p.durationMonths,
    totalSessions: p.totalSessions,
    dueMonths: p.installmentRules.length ? p.installmentRules.map((r) => r.dueMonth) : [1],
  }));
}

// ───────────────────────── Commands ─────────────────────────

export async function createCourse(user: CurrentUser, input: unknown) {
  requireCatalogue(user);
  const data = parseOrThrow(courseSchema, input);
  return transaction(async (tx) => {
    const course = await tx.course.create({ data: { ...data, organizationId: user.organizationId } });
    await writeAudit(tx, { userId: user.id, entityType: "course", entityId: course.id, action: "CREATE", newValues: data });
    return course;
  });
}

export async function updateCourse(user: CurrentUser, id: string, input: unknown) {
  requireCatalogue(user);
  const course = await getCourse(user, id);
  const data = parseOrThrow(courseSchema, input);
  await transaction(async (tx) => {
    await tx.course.update({ where: { id }, data });
    await writeAudit(tx, {
      userId: user.id, entityType: "course", entityId: id, action: "UPDATE",
      oldValues: { courseName: course.courseName, description: course.description, isActive: course.isActive }, newValues: data,
    });
  });
}

async function replaceRules(tx: Parameters<Parameters<typeof transaction>[0]>[0], packageId: string, dueMonths: number[], durationMonths: number) {
  const sorted = [...dueMonths].sort((a, b) => a - b);
  if (new Set(sorted).size !== sorted.length) throw new ConflictError("Each instalment needs a different due month");
  if (sorted[sorted.length - 1] > durationMonths) throw new ConflictError("An instalment is due after the package ends");
  await tx.packageInstallmentRule.deleteMany({ where: { packageId } });
  await tx.packageInstallmentRule.createMany({
    data: sorted.map((dueMonth, i) => ({ packageId, installmentNumber: i + 1, dueMonth })),
  });
  return sorted;
}

export async function createPackage(user: CurrentUser, courseId: string, input: unknown) {
  requireCatalogue(user);
  await getCourse(user, courseId);
  const { dueMonths, ...data } = parseOrThrow(packageSchema, input);
  return transaction(async (tx) => {
    const pkg = await tx.coursePackage.create({ data: { ...data, courseId } });
    const rules = await replaceRules(tx, pkg.id, dueMonths, data.durationMonths);
    await writeAudit(tx, { userId: user.id, entityType: "course_package", entityId: pkg.id, action: "CREATE", newValues: { ...data, dueMonths: rules } });
    return pkg;
  });
}

/** Rule changes apply to new enrolments only; existing instalments are already stored. */
export async function updatePackage(user: CurrentUser, courseId: string, packageId: string, input: unknown) {
  requireCatalogue(user);
  assertId(packageId);
  const course = await getCourse(user, courseId);
  const pkg = course.packages.find((p) => p.id === packageId);
  if (!pkg) throw new NotFoundError("Package not found");
  const { dueMonths, ...data } = parseOrThrow(packageSchema, input);
  await transaction(async (tx) => {
    await tx.coursePackage.update({ where: { id: packageId }, data });
    const rules = await replaceRules(tx, packageId, dueMonths, data.durationMonths);
    await writeAudit(tx, {
      userId: user.id, entityType: "course_package", entityId: packageId, action: "UPDATE",
      oldValues: {
        packageName: pkg.packageName, durationMonths: pkg.durationMonths, totalSessions: pkg.totalSessions,
        sessionDurationMinutes: pkg.sessionDurationMinutes, isActive: pkg.isActive, dueMonths: pkg.installmentRules.map((r) => r.dueMonth),
      },
      newValues: { ...data, dueMonths: rules },
    });
  });
}

/**
 * Adds a price from a date. Prices are never overwritten: the price currently in force is closed
 * the day before, so enrolments keep the fee that applied on their start date.
 */
export async function setPrice(user: CurrentUser, input: unknown) {
  requireCatalogue(user);
  const data = parseOrThrow(priceSchema, input);
  const from = parseDateOnly(data.effectiveFrom);
  const [branch, pkg] = await Promise.all([
    prisma.branch.findFirst({ where: { id: data.branchId, organizationId: user.organizationId } }),
    prisma.coursePackage.findFirst({ where: { id: data.packageId, course: { organizationId: user.organizationId } } }),
  ]);
  if (!branch || !pkg) throw new NotFoundError();

  return transaction(async (tx) => {
    const key = { branchId: data.branchId, packageId: data.packageId, gradeGroupId: data.gradeGroupId, isActive: true };
    const later = await tx.coursePrice.findFirst({ where: { ...key, effectiveFrom: { gte: from } }, orderBy: { effectiveFrom: "asc" } });
    if (later) {
      throw new ConflictError(
        `A price already starts on ${formatDate(later.effectiveFrom)}. Choose a later date, or retire that price first.`,
      );
    }
    const current = await tx.coursePrice.findFirst({
      where: { ...key, effectiveFrom: { lt: from }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: from } }] },
      orderBy: { effectiveFrom: "desc" },
    });
    if (current) await tx.coursePrice.update({ where: { id: current.id }, data: { effectiveUntil: addDays(from, -1) } });
    const price = await tx.coursePrice.create({
      data: { branchId: data.branchId, packageId: data.packageId, gradeGroupId: data.gradeGroupId, feeAmount: toDecimal(data.feeAmount), effectiveFrom: from },
    });
    await writeAudit(tx, {
      userId: user.id, branchId: data.branchId, entityType: "course_price", entityId: price.id, action: "CREATE",
      oldValues: current ? { previousPriceId: current.id, previousFee: paiseToInput(toPaise(current.feeAmount)) } : undefined,
      newValues: { fee: paiseToInput(data.feeAmount), effectiveFrom: data.effectiveFrom, packageId: data.packageId, gradeGroupId: data.gradeGroupId },
    });
    return price;
  });
}

/** Retires a future (not yet started) price; past prices stay for history. */
export async function retirePrice(user: CurrentUser, priceId: string) {
  requireCatalogue(user);
  assertId(priceId);
  const price = await prisma.coursePrice.findFirst({ where: { id: priceId, branch: { organizationId: user.organizationId } } });
  if (!price || !price.isActive) throw new NotFoundError();
  if (price.effectiveFrom <= parseDateOnly(todayIst())) throw new ConflictError("Only prices that have not started yet can be retired");
  await transaction(async (tx) => {
    await tx.coursePrice.update({ where: { id: priceId }, data: { isActive: false } });
    // Re-open the price that was closed for it, so there is no gap.
    const prev = await tx.coursePrice.findFirst({
      where: { branchId: price.branchId, packageId: price.packageId, gradeGroupId: price.gradeGroupId, isActive: true, effectiveUntil: addDays(price.effectiveFrom, -1) },
    });
    if (prev && !price.effectiveUntil) await tx.coursePrice.update({ where: { id: prev.id }, data: { effectiveUntil: null } });
    else if (prev) await tx.coursePrice.update({ where: { id: prev.id }, data: { effectiveUntil: price.effectiveUntil } });
    await writeAudit(tx, { userId: user.id, branchId: price.branchId, entityType: "course_price", entityId: priceId, action: "RETIRE" });
  });
}
