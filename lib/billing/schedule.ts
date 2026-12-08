/** Pure date helpers for fee schedules. DATE columns are handled as UTC midnight. */

export function addMonthsClamped(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const target = new Date(Date.UTC(y, m, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

/** Due date for an instalment rule: start + (dueMonth − 1) months. */
export function dueDateFor(start: Date, dueMonth: number) {
  return addMonthsClamped(start, dueMonth - 1);
}

/** Expected end: start + duration months − 1 day. */
export function expectedEndFor(start: Date, durationMonths: number) {
  return addDays(addMonthsClamped(start, durationMonths), -1);
}

export type InstallmentState = "PENDING" | "PARTIAL" | "PAID" | "WAIVED";

/** Stored status from amounts (overdue is derived at read time from the due date). */
export function installmentStatus(due: number, paid: number, waived: number): InstallmentState {
  if (paid + waived >= due) return paid === 0 && waived > 0 ? "WAIVED" : "PAID";
  return paid > 0 ? "PARTIAL" : "PENDING";
}
