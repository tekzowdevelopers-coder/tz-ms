// Shared by server and client code.
import type { LeadStatus } from "@prisma/client";

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  DEMO_SCHEDULED: "Demo scheduled",
  DEMO_COMPLETED: "Demo completed",
  FOLLOW_UP: "Follow-up",
  CONVERTED: "Converted",
  NOT_INTERESTED: "Not interested",
  LOST: "Lost",
};

export const OPEN_LEAD_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "DEMO_SCHEDULED", "DEMO_COMPLETED", "FOLLOW_UP"];
export const CLOSED_LEAD_STATUSES: LeadStatus[] = ["CONVERTED", "NOT_INTERESTED", "LOST"];

/** Statuses staff can set by hand. Demo statuses come from demo scheduling; CONVERTED from conversion. */
export const MANUAL_LEAD_STATUSES = ["NEW", "CONTACTED", "FOLLOW_UP", "NOT_INTERESTED", "LOST"] as const;

export const LEAD_SOURCES = [
  "Walk-in", "Phone call", "WhatsApp", "Website", "Instagram", "Facebook", "Google", "Referral", "School event", "Other",
] as const;

export const ACTIVITY_TYPES = {
  CALL: "Phone call",
  WHATSAPP: "WhatsApp",
  VISIT: "Branch visit",
  EMAIL: "Email",
  NOTE: "Note",
} as const;
export type ManualActivityType = keyof typeof ACTIVITY_TYPES;

/** Labels for system-generated timeline entries. */
export const SYSTEM_ACTIVITY_LABELS: Record<string, string> = {
  CREATED: "Enquiry created",
  UPDATED: "Details updated",
  STATUS_CHANGE: "Status changed",
  FOLLOW_UP_SET: "Follow-up scheduled",
  DEMO_SCHEDULED: "Demo scheduled",
  DEMO_RESCHEDULED: "Demo rescheduled",
  DEMO_COMPLETED: "Demo completed",
  DEMO_CANCELLED: "Demo cancelled",
  CONVERTED: "Converted to student",
};

export const DEMO_OUTCOMES = {
  INTERESTED: "Interested – ready for admission",
  FOLLOW_UP: "Follow up later",
  NOT_INTERESTED: "Not interested",
} as const;
export type DemoOutcome = keyof typeof DEMO_OUTCOMES;

export const RELATIONSHIPS = ["Mother", "Father", "Guardian", "Grandparent", "Other"] as const;

export const STUDENT_STATUS_LABELS = {
  ACTIVE: "Active",
  INACTIVE: "Inactive",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
} as const;
