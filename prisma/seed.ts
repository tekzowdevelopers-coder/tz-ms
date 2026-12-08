/**
 * Seed data for TEKZOW STEMHub.
 * Idempotent: safe to run more than once.
 *
 * Demo logins (development only – change or remove before production):
 *   password for all demo users: SEED_PASSWORD env var, or "ChangeMe@123"
 */
import { PrismaClient, AppRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const SEED_PASSWORD = process.env.SEED_PASSWORD ?? "ChangeMe@123";

async function main() {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);

  // ── Organization ────────────────────────────────────────────────────
  const org =
    (await prisma.organization.findFirst({ where: { name: "Tekzow STEMHub" } })) ??
    (await prisma.organization.create({ data: { name: "Tekzow STEMHub" } }));

  // ── Branches ────────────────────────────────────────────────────────
  const branchData = [
    { branchCode: "HO", branchName: "Tekzow STEMHub – Head Office" },
    { branchCode: "RRN", branchName: "Bengaluru – RR Nagar" },
    { branchCode: "HSR", branchName: "Hosur" },
  ];
  const branches: Record<string, { id: string }> = {};
  for (const b of branchData) {
    branches[b.branchCode] = await prisma.branch.upsert({
      where: { organizationId_branchCode: { organizationId: org.id, branchCode: b.branchCode } },
      update: { branchName: b.branchName },
      create: { ...b, organizationId: org.id },
    });
  }

  // ── Grade groups ────────────────────────────────────────────────────
  const gradeData = [
    { name: "Grades 1–3", minimumGrade: 1, maximumGrade: 3 },
    { name: "Grades 4–6", minimumGrade: 4, maximumGrade: 6 },
    { name: "Grades 7–10", minimumGrade: 7, maximumGrade: 10 },
  ];
  const grades: { id: string; name: string }[] = [];
  for (const g of gradeData) {
    grades.push(
      (await prisma.gradeGroup.findFirst({ where: { name: g.name } })) ??
        (await prisma.gradeGroup.create({ data: g })),
    );
  }

  // ── Course, packages, instalment rules ──────────────────────────────
  const course =
    (await prisma.course.findFirst({ where: { organizationId: org.id, courseName: "Robotics" } })) ??
    (await prisma.course.create({
      data: { organizationId: org.id, courseName: "Robotics", description: "STEMHub Robotics programme" },
    }));

  const packageData = [
    { packageName: "Robotics 6 Months", durationMonths: 6, totalSessions: 50, dueMonths: [1, 3] },
    { packageName: "Robotics 12 Months", durationMonths: 12, totalSessions: 100, dueMonths: [1, 3, 5, 7] },
  ];
  const packages: { id: string; durationMonths: number }[] = [];
  for (const p of packageData) {
    const pkg =
      (await prisma.coursePackage.findFirst({ where: { courseId: course.id, packageName: p.packageName } })) ??
      (await prisma.coursePackage.create({
        data: {
          courseId: course.id,
          packageName: p.packageName,
          durationMonths: p.durationMonths,
          totalSessions: p.totalSessions,
          sessionDurationMinutes: 90,
        },
      }));
    packages.push(pkg);

    for (const [i, dueMonth] of p.dueMonths.entries()) {
      await prisma.packageInstallmentRule.upsert({
        where: { packageId_installmentNumber: { packageId: pkg.id, installmentNumber: i + 1 } },
        update: { dueMonth },
        create: { packageId: pkg.id, installmentNumber: i + 1, dueMonth },
      });
    }
  }

  // ── Sample grade-based prices (PLACEHOLDER amounts – edit in the app) ─
  const samplePrices: Record<number, number[]> = {
    6: [18000, 21000, 24000],
    12: [32000, 38000, 44000],
  };
  for (const code of ["RRN", "HSR"]) {
    for (const pkg of packages) {
      for (const [gi, grade] of grades.entries()) {
        const exists = await prisma.coursePrice.findFirst({
          where: { branchId: branches[code].id, packageId: pkg.id, gradeGroupId: grade.id },
        });
        if (!exists) {
          await prisma.coursePrice.create({
            data: {
              branchId: branches[code].id,
              packageId: pkg.id,
              gradeGroupId: grade.id,
              feeAmount: samplePrices[pkg.durationMonths][gi],
              effectiveFrom: new Date("2026-01-01"),
            },
          });
        }
      }
    }
  }

  // ── Expense categories ──────────────────────────────────────────────
  for (const categoryName of ["Rent", "Salaries", "Robotics Kits", "Utilities", "Marketing", "Miscellaneous"]) {
    await prisma.expenseCategory.upsert({
      where: { organizationId_categoryName: { organizationId: org.id, categoryName } },
      update: {},
      create: { organizationId: org.id, categoryName },
    });
  }

  // ── Demo users ──────────────────────────────────────────────────────
  const users: { email: string; fullName: string; roles: [string, AppRole][] }[] = [
    { email: "superadmin@stemhub.local", fullName: "Super Admin", roles: [["HO", "SUPER_ADMIN"]] },
    { email: "rrnagar.admin@stemhub.local", fullName: "RR Nagar Admin", roles: [["RRN", "BRANCH_ADMIN"]] },
    { email: "hosur.admin@stemhub.local", fullName: "Hosur Admin", roles: [["HSR", "BRANCH_ADMIN"]] },
    { email: "accounts@stemhub.local", fullName: "Accountant", roles: [["RRN", "ACCOUNTANT"], ["HSR", "ACCOUNTANT"]] },
    { email: "instructor.rrn@stemhub.local", fullName: "RR Nagar Instructor", roles: [["RRN", "INSTRUCTOR"]] },
    { email: "parent@stemhub.local", fullName: "Demo Parent", roles: [["RRN", "PARENT"]] },
  ];
  for (const u of users) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: { email: u.email, fullName: u.fullName, passwordHash },
    });
    for (const [code, role] of u.roles) {
      await prisma.userBranchRole.upsert({
        where: { userId_branchId_role: { userId: user.id, branchId: branches[code].id, role } },
        update: {},
        create: { userId: user.id, branchId: branches[code].id, role },
      });
    }
    if (u.roles.some(([, r]) => r === "INSTRUCTOR")) {
      await prisma.instructor.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id, branchId: branches.RRN.id, employeeCode: "RRN-INS-001" },
      });
    }
    if (u.roles.some(([, r]) => r === "PARENT")) {
      await prisma.parent.upsert({
        where: { userId: user.id },
        update: {},
        create: { userId: user.id, parentName: u.fullName, phone: "9000000000", email: u.email },
      });
    }
  }

  console.log("Seed complete. Demo password:", process.env.SEED_PASSWORD ? "(from SEED_PASSWORD)" : SEED_PASSWORD);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
