import { apiHandler } from "@/lib/http";
import { listNotifications, markAllRead } from "@/lib/notifications/service";

export async function GET(req: Request) {
  const unreadOnly = new URL(req.url).searchParams.get("unread") === "1";
  return apiHandler((user) => listNotifications(user, { unreadOnly }));
}

/** Marks every notification as read. */
export async function POST() {
  return apiHandler(async (user) => {
    await markAllRead(user);
    return { ok: true };
  });
}
