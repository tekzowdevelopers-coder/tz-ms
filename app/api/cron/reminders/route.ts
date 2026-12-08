import { NextResponse } from "next/server";
import { runDailyReminders } from "@/lib/notifications/reminders";

/**
 * Daily reminders (Vercel Cron). Vercel sends "Authorization: Bearer $CRON_SECRET".
 * Idempotent: running it twice creates no duplicate notifications.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runDailyReminders());
}
