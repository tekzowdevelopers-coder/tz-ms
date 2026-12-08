import { z } from "zod";
import { RELATIONSHIPS, STUDENT_STATUS_LABELS } from "@/lib/leads/constants";
import { checkbox, optDate, optEmail, optText, optUuid, phone, reqText } from "./common";

export const studentFieldsSchema = z.object({
  fullName: reqText(150, "Student name"),
  dateOfBirth: optDate,
  schoolName: optText(150),
  gradeGroupId: optUuid,
  admissionDate: optDate,
});

export const studentUpdateSchema = studentFieldsSchema.extend({
  status: z.enum(Object.keys(STUDENT_STATUS_LABELS) as [keyof typeof STUDENT_STATUS_LABELS], "Choose a status"),
});

/**
 * Parent for a student. parentMode:
 *  - "" (auto): create a new parent unless one with the same phone exists, in which case the user must choose
 *  - "NEW": create a new parent record even if the phone matches
 *  - "EXISTING": link existingParentId
 */
export const parentLinkSchema = z
  .object({
    parentMode: z.enum(["", "NEW", "EXISTING"]).default(""),
    existingParentId: optUuid,
    parentName: optText(150),
    parentPhone: z.preprocess((v) => (v === "" ? undefined : v), phone.optional()),
    parentEmail: optEmail,
    parentAddress: optText(500),
    relationship: z.enum(RELATIONSHIPS, "Choose the relationship"),
    isPrimary: checkbox.optional(),
    canViewFinance: checkbox.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.parentMode === "EXISTING") {
      if (!v.existingParentId) ctx.addIssue({ code: "custom", path: ["existingParentId"], message: "Choose a parent" });
      return;
    }
    if (!v.parentName) ctx.addIssue({ code: "custom", path: ["parentName"], message: "Parent name is required" });
    if (!v.parentPhone) ctx.addIssue({ code: "custom", path: ["parentPhone"], message: "Phone is required" });
  });

export const parentUpdateSchema = z.object({
  parentName: reqText(150, "Parent name"),
  parentPhone: phone,
  parentEmail: optEmail,
  parentAddress: optText(500),
});

export const parentLinkUpdateSchema = z.object({
  relationship: z.enum(RELATIONSHIPS, "Choose the relationship"),
  isPrimary: checkbox,
  canViewFinance: checkbox,
});

export const newStudentSchema = studentFieldsSchema.extend({ branchId: z.uuid("Select a branch") });

export const convertSchema = z.object({
  studentMode: z.enum(["NEW", "EXISTING"]).default("NEW"),
  existingStudentId: optUuid,
});
