import { z } from "zod";
import { ACTIVITY_TYPES, DEMO_OUTCOMES, MANUAL_LEAD_STATUSES } from "@/lib/leads/constants";
import { checkbox, dateTimeLocal, optDateTimeLocal, optEmail, optText, optUuid, phone, reqText } from "./common";

export const leadSchema = z.object({
  branchId: z.uuid("Select a branch"),
  studentName: reqText(150, "Student name"),
  parentName: reqText(150, "Parent name"),
  parentPhone: phone,
  parentEmail: optEmail,
  schoolName: optText(150),
  gradeGroupId: optUuid,
  interestedCourseId: optUuid,
  source: optText(50),
  assignedTo: optUuid,
  nextFollowUpAt: optDateTimeLocal,
  notes: optText(2000),
  allowDuplicate: checkbox.optional(),
});

export const activitySchema = z.object({
  activityType: z.enum(Object.keys(ACTIVITY_TYPES) as [keyof typeof ACTIVITY_TYPES, ...(keyof typeof ACTIVITY_TYPES)[]], "Choose a type"),
  description: reqText(2000, "Details"),
  nextFollowUpAt: optDateTimeLocal,
});

export const statusSchema = z
  .object({
    status: z.enum(MANUAL_LEAD_STATUSES, "Choose a status"),
    nextFollowUpAt: optDateTimeLocal,
    reason: optText(500),
  })
  .refine((v) => v.status !== "FOLLOW_UP" || v.nextFollowUpAt, {
    path: ["nextFollowUpAt"],
    message: "Set the follow-up date",
  });

export const demoScheduleSchema = z.object({
  scheduledAt: dateTimeLocal,
  durationMinutes: z.coerce.number().int().min(15, "At least 15 minutes").max(480).default(90),
  instructorId: optUuid,
});

export const demoOutcomeSchema = z
  .object({
    status: z.enum(["COMPLETED", "CANCELLED"], "Choose what happened"),
    outcome: z.preprocess((v) => (v === "" ? undefined : v), z.enum(Object.keys(DEMO_OUTCOMES) as [keyof typeof DEMO_OUTCOMES]).optional()),
    feedback: optText(2000),
    nextFollowUpAt: optDateTimeLocal,
  })
  .refine((v) => v.status !== "COMPLETED" || v.outcome, { path: ["outcome"], message: "Choose the outcome" })
  .refine((v) => v.outcome !== "FOLLOW_UP" || v.nextFollowUpAt, { path: ["nextFollowUpAt"], message: "Set the follow-up date" });
