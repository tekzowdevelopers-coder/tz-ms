export const WEEKDAYS = [
  { id: "MON", label: "Mon" },
  { id: "TUE", label: "Tue" },
  { id: "WED", label: "Wed" },
  { id: "THU", label: "Thu" },
  { id: "FRI", label: "Fri" },
  { id: "SAT", label: "Sat" },
  { id: "SUN", label: "Sun" },
] as const;
export type Weekday = (typeof WEEKDAYS)[number]["id"];

export const ATTENDANCE_STATUSES = [
  { id: "PRESENT", label: "Present", short: "P", tone: "bg-emerald-500 text-white border-emerald-500" },
  { id: "ABSENT", label: "Absent", short: "A", tone: "bg-rose-500 text-white border-rose-500" },
  { id: "LEAVE", label: "Leave", short: "L", tone: "bg-amber-400 text-navy border-amber-400" },
  { id: "RESCHEDULED", label: "Rescheduled", short: "R", tone: "bg-sky-500 text-white border-sky-500" },
  { id: "CANCELLED", label: "Cancelled", short: "C", tone: "bg-slate-400 text-white border-slate-400" },
] as const;

export const SESSION_STATUS_LABELS = {
  SCHEDULED: "Scheduled",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  RESCHEDULED: "Rescheduled",
} as const;
