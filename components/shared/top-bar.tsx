import Link from "next/link";
import { Bell, KeyRound } from "lucide-react";
import { prisma } from "@/lib/database/prisma";
import { getCurrentUser } from "@/lib/permissions";

/** Notifications bell and account link (session-dependent; rendered inside Suspense). */
export async function TopBarActions({ portal }: { portal: "admin" | "instructor" | "parent" }) {
  const user = await getCurrentUser();
  if (!user) return null;
  const unread = await prisma.notification.count({ where: { userId: user.id, isRead: false } });
  return (
    <>
      <Link href={`/${portal}/notifications`} aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`} className="relative rounded-md p-2 text-slate-500 transition hover:bg-slate-100 hover:text-navy">
        <Bell size={18} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Link>
      <Link href="/account" aria-label="Account and password" className="rounded-md p-2 text-slate-500 transition hover:bg-slate-100 hover:text-navy">
        <KeyRound size={18} />
      </Link>
    </>
  );
}
