import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/forms/action-form";
import { PageHeader } from "@/components/shared/portal-shell";
import { EmptyState } from "@/components/ui/stat-card";
import { markAllReadAction, markReadAction } from "@/app/admin/notifications/actions";
import { formatDateTime } from "@/lib/dates";
import { listNotifications } from "@/lib/notifications/service";
import type { CurrentUser } from "@/lib/permissions";

const TONE: Record<string, string> = {
  FEE_OVERDUE: "bg-rose-500",
  FEE_DUE: "bg-amber-400",
  ATTENDANCE_PENDING: "bg-amber-400",
  EXPENSE_PENDING: "bg-violet-500",
  PAYMENT_RECEIVED: "bg-emerald-500",
  CLASS_REPORT: "bg-cyan",
};

/** Notification inbox shared by every portal. */
export async function NotificationInbox({ user }: { user: CurrentUser }) {
  const items = await listNotifications(user);
  const unread = items.filter((n) => !n.isRead).length;
  return (
    <>
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : "You're all caught up"}
        actions={unread > 0 && (
          <ActionForm action={markAllReadAction}><SubmitButton variant="secondary" pendingText="…">Mark all as read</SubmitButton></ActionForm>
        )}
      />
      <div className="card">
        {items.length === 0 ? (
          <EmptyState icon="messages" title="No notifications yet">Reminders about fees, classes and approvals appear here.</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((n) => (
              <li key={n.id} className={`flex items-start gap-3 px-5 py-4 ${n.isRead ? "" : "bg-cyan/5"}`}>
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${n.isRead ? "bg-slate-200" : (TONE[n.notificationType ?? ""] ?? "bg-cyan")}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm ${n.isRead ? "text-slate-600" : "font-semibold text-navy"}`}>{n.title}</p>
                  <p className="mt-0.5 text-sm text-slate-500">{n.message}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {formatDateTime(n.createdAt)}
                    {n.link && <> · <Link href={n.link} className="link">Open</Link></>}
                  </p>
                </div>
                {!n.isRead && (
                  <ActionForm action={markReadAction.bind(null, n.id)}>
                    <SubmitButton variant="secondary" pendingText="…" className="px-2! py-1! text-xs">Mark read</SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
