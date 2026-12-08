import { NotificationInbox } from "@/components/shared/notification-list";
import { requirePortal } from "@/lib/permissions";

export const metadata = { title: "Notifications · STEMHub" };

export default async function NotificationsPage() {
  const user = await requirePortal("parent");
  return <NotificationInbox user={user} />;
}
