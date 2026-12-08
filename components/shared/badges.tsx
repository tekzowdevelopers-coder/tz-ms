import type { DemoStatus, LeadStatus, StudentStatus } from "@prisma/client";
import { LEAD_STATUS_LABELS, STUDENT_STATUS_LABELS } from "@/lib/leads/constants";

const LEAD_COLORS: Record<LeadStatus, string> = {
  NEW: "bg-sky-50 text-sky-700",
  CONTACTED: "bg-indigo-50 text-indigo-700",
  DEMO_SCHEDULED: "bg-violet-50 text-violet-700",
  DEMO_COMPLETED: "bg-cyan-50 text-cyan-800",
  FOLLOW_UP: "bg-amber-50 text-amber-700",
  CONVERTED: "bg-emerald-50 text-emerald-700",
  NOT_INTERESTED: "bg-slate-100 text-slate-500",
  LOST: "bg-slate-100 text-slate-500",
};

const base = "inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";

export function LeadStatusBadge({ status }: { status: LeadStatus }) {
  return <span className={`${base} ${LEAD_COLORS[status]}`}>{LEAD_STATUS_LABELS[status]}</span>;
}

export function DemoStatusBadge({ status }: { status: DemoStatus }) {
  const color = {
    SCHEDULED: "bg-violet-50 text-violet-700",
    COMPLETED: "bg-emerald-50 text-emerald-700",
    CANCELLED: "bg-slate-100 text-slate-500",
    RESCHEDULED: "bg-slate-100 text-slate-500",
  }[status];
  return <span className={`${base} ${color}`}>{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
}

export function StudentStatusBadge({ status }: { status: StudentStatus }) {
  const color = status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500";
  return <span className={`${base} ${color}`}>{STUDENT_STATUS_LABELS[status]}</span>;
}

const ENROLMENT_COLORS = {
  ACTIVE: "bg-emerald-50 text-emerald-700",
  ON_HOLD: "bg-amber-50 text-amber-700",
  COMPLETED: "bg-sky-50 text-sky-700",
  CANCELLED: "bg-slate-100 text-slate-500",
} as const;
const ENROLMENT_LABELS = { ACTIVE: "Active", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELLED: "Cancelled" } as const;

export function EnrolmentStatusBadge({ status }: { status: keyof typeof ENROLMENT_COLORS }) {
  return <span className={`${base} ${ENROLMENT_COLORS[status]}`}>{ENROLMENT_LABELS[status]}</span>;
}

/** Instalment state; "overdue" is derived from the due date, so it is passed separately. */
export function InstallmentBadge({ status, overdue }: { status: "PENDING" | "PARTIAL" | "PAID" | "WAIVED"; overdue?: boolean }) {
  if (overdue) return <span className={`${base} bg-rose-50 text-rose-700`}>{status === "PARTIAL" ? "Part paid · overdue" : "Overdue"}</span>;
  const map = {
    PENDING: ["bg-slate-100 text-slate-600", "Due"],
    PARTIAL: ["bg-amber-50 text-amber-700", "Part paid"],
    PAID: ["bg-emerald-50 text-emerald-700", "Paid"],
    WAIVED: ["bg-violet-50 text-violet-700", "Waived"],
  } as const;
  const [cls, label] = map[status];
  return <span className={`${base} ${cls}`}>{label}</span>;
}

export function PaymentStatusBadge({ status, refunded }: { status: "SUCCESS" | "PENDING" | "FAILED" | "REFUNDED"; refunded?: boolean }) {
  if (status === "REFUNDED") return <span className={`${base} bg-rose-50 text-rose-700`}>Refunded</span>;
  if (status === "SUCCESS" && refunded) return <span className={`${base} bg-amber-50 text-amber-700`}>Part refunded</span>;
  if (status === "SUCCESS") return <span className={`${base} bg-emerald-50 text-emerald-700`}>Received</span>;
  return <span className={`${base} bg-slate-100 text-slate-500`}>{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
}
