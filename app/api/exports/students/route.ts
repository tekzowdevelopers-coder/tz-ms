import { NextResponse } from "next/server";
import type { StudentStatus } from "@prisma/client";
import { prisma } from "@/lib/database/prisma";
import { toPaise } from "@/lib/money";
import { STUDENT_VIEWERS, canAccessAny, getCurrentUser } from "@/lib/permissions";
import { workbook, xlsxResponse } from "@/lib/reports/excel";
import { studentScopeWhere } from "@/lib/students/service";
import { todayIst } from "@/lib/dates";

const STATUSES = ["ACTIVE", "INACTIVE", "COMPLETED", "ARCHIVED"];

/** Student register with primary parent, current enrolments and fee balance. ?branchId=&status= */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessAny(user, STUDENT_VIEWERS)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const s = new URL(req.url).searchParams;
  const status = STATUSES.includes(s.get("status") ?? "") ? (s.get("status") as StudentStatus) : undefined;
  const branchId = s.get("branchId") || undefined;

  const students = await prisma.student.findMany({
    where: { AND: [studentScopeWhere(user), ...(branchId ? [{ branchId }] : []), ...(status ? [{ status }] : [])] },
    orderBy: [{ branch: { branchCode: "asc" } }, { studentCode: "asc" }],
    take: 20_000,
    include: {
      branch: { select: { branchCode: true } },
      gradeGroup: { select: { name: true } },
      parents: { where: { isPrimary: true }, include: { parent: { select: { parentName: true, phone: true, email: true } } } },
      enrolments: { where: { status: "ACTIVE" }, select: { id: true, package: { select: { packageName: true } } } },
    },
  });
  const ids = students.flatMap((st) => st.enrolments.map((e) => e.id));
  const fin = ids.length
    ? await prisma.$queryRaw<{ enrolment_id: string; outstanding: unknown; overdue: unknown }[]>`
        SELECT enrolment_id, outstanding, overdue FROM enrolment_finance WHERE enrolment_id = ANY(${ids}::uuid[])`
    : [];
  const byId = new Map(fin.map((f) => [f.enrolment_id, f]));
  const rs = (v: unknown) => toPaise(v as never) / 100;

  const buf = await workbook([
    {
      name: "Students",
      title: `Student register — exported ${todayIst()}`,
      columns: [
        { header: "Branch", key: "branch" }, { header: "Code", key: "code", width: 16 }, { header: "Name", key: "name", width: 26 },
        { header: "Grade group", key: "grade", width: 16 }, { header: "School", key: "school", width: 24 }, { header: "Status", key: "status" },
        { header: "Admitted", key: "admitted", date: true }, { header: "Parent", key: "parent", width: 22 }, { header: "Phone", key: "phone", width: 14 },
        { header: "Email", key: "email", width: 26 }, { header: "Active packages", key: "packages", width: 30 },
        { header: "Outstanding", key: "outstanding", money: true, width: 14 }, { header: "Overdue", key: "overdue", money: true, width: 14 },
      ],
      rows: students.map((st) => {
        const p = st.parents[0]?.parent;
        return {
          branch: st.branch.branchCode, code: st.studentCode, name: st.fullName, grade: st.gradeGroup?.name, school: st.schoolName, status: st.status,
          admitted: st.admissionDate, parent: p?.parentName, phone: p?.phone, email: p?.email,
          packages: st.enrolments.map((e) => e.package.packageName).join(", "),
          outstanding: st.enrolments.reduce((sum, e) => sum + rs(byId.get(e.id)?.outstanding ?? 0), 0),
          overdue: st.enrolments.reduce((sum, e) => sum + rs(byId.get(e.id)?.overdue ?? 0), 0),
        };
      }),
    },
  ]);
  return xlsxResponse(buf, `stemhub-students-${todayIst()}.xlsx`);
}
