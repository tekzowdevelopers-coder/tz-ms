import type { AppRole, EnrolmentStatus } from "@prisma/client";

/** Create/cancel enrolments, waive instalments and refund payments (Super Admin always included). */
export const ENROLMENT_MANAGERS: AppRole[] = ["BRANCH_ADMIN"];
/** View fees and record payments. */
export const FINANCE_STAFF: AppRole[] = ["BRANCH_ADMIN", "ACCOUNTANT"];

export const PAYMENT_METHODS = [
  { id: "CASH", label: "Cash" },
  { id: "UPI", label: "UPI" },
  { id: "CARD", label: "Card" },
  { id: "BANK_TRANSFER", label: "Bank transfer" },
  { id: "CHEQUE", label: "Cheque" },
] as const;

export const PAYMENT_METHOD_LABELS: Record<string, string> = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.id, m.label]));

export const ENROLMENT_STATUS_LABELS: Record<EnrolmentStatus, string> = {
  ACTIVE: "Active",
  ON_HOLD: "On hold",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};
