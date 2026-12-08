import "server-only";
import { transaction } from "@/lib/database/prisma";
import { writeAudit } from "@/lib/audit";
import { ConflictError, NotFoundError, assertId, parseOrThrow, ValidationError } from "@/lib/errors";
import { ADMISSION_MANAGERS, assertBranchAccess, type CurrentUser } from "@/lib/permissions";
import { createStudentRecord, linkParentTx, resolveParent } from "@/lib/students/service";
import { convertSchema, parentLinkSchema, studentFieldsSchema } from "@/lib/validation/student";

/**
 * Converts an enquiry into a student profile with a linked parent, in one transaction.
 * Can link to an existing student instead of creating a duplicate profile.
 */
export async function convertLead(user: CurrentUser, leadId: string, input: Record<string, unknown>) {
  assertId(leadId);
  const mode = parseOrThrow(convertSchema, input);
  const studentFields = mode.studentMode === "NEW" ? parseOrThrow(studentFieldsSchema, input) : null;
  const parent = parseOrThrow(parentLinkSchema, input);

  return transaction(async (tx) => {
    // Lock the lead so two people can't convert it at the same time.
    await tx.$queryRaw`SELECT id FROM leads WHERE id = ${leadId}::uuid FOR UPDATE`;
    const lead = await tx.lead.findUnique({ where: { id: leadId } });
    if (!lead || lead.organizationId !== user.organizationId) throw new NotFoundError("Enquiry not found");
    await assertBranchAccess(user, lead.branchId, ADMISSION_MANAGERS);
    if (lead.status === "CONVERTED") throw new ConflictError("This enquiry has already been converted", { studentId: lead.convertedStudentId });

    let student: { id: string; branchId: string };
    let createdStudent = false;
    if (mode.studentMode === "EXISTING") {
      if (!mode.existingStudentId) throw new ValidationError({ existingStudentId: ["Choose the existing student"] });
      const existing = await tx.student.findUnique({ where: { id: mode.existingStudentId }, select: { id: true, branchId: true, organizationId: true } });
      if (!existing || existing.organizationId !== user.organizationId) throw new ValidationError({ existingStudentId: ["Choose the existing student"] });
      await assertBranchAccess(user, existing.branchId, ADMISSION_MANAGERS);
      student = existing;
    } else {
      student = await createStudentRecord(tx, user, lead.branchId, studentFields!);
      createdStudent = true;
    }

    // Link the parent unless the chosen existing parent is already linked to this student.
    const parentId = await resolveParent(tx, user, parent);
    const alreadyLinked = await tx.parentStudent.findUnique({ where: { parentId_studentId: { parentId, studentId: student.id } } });
    if (!alreadyLinked) {
      await linkParentTx(tx, user, student, parentId, { relationship: parent.relationship, isPrimary: createdStudent || parent.isPrimary, canViewFinance: parent.canViewFinance ?? true });
    }

    await tx.lead.update({ where: { id: leadId }, data: { status: "CONVERTED", convertedStudentId: student.id, nextFollowUpAt: null } });
    await tx.leadActivity.create({
      data: { leadId, activityType: "CONVERTED", description: createdStudent ? "New student profile created" : "Linked to existing student", createdBy: user.id },
    });
    await writeAudit(tx, {
      userId: user.id, branchId: lead.branchId, entityType: "lead", entityId: leadId, action: "CONVERT",
      oldValues: { status: lead.status }, newValues: { status: "CONVERTED", studentId: student.id, parentId, createdStudent },
    });
    return { studentId: student.id };
  });
}
