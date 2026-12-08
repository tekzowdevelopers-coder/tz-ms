// All user-facing times are India Standard Time. The server may run in UTC (Vercel).
export const TIME_ZONE = "Asia/Kolkata";
const IST_OFFSET = "+05:30";

/** Parses a <input type="datetime-local"> value ("2026-12-08T16:30") as IST. */
export function parseIstDateTime(value: string): Date {
  return new Date(`${value.length === 16 ? `${value}:00` : value}${IST_OFFSET}`);
}

/** Parses a <input type="date"> value as a calendar date (stored in DATE columns). */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00Z`);
}

function istParts(d: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/** Value for a datetime-local input, in IST. */
export function toIstInput(d: Date | null | undefined) {
  if (!d) return "";
  const p = istParts(d);
  return `${p.date}T${p.time}`;
}

/** Value for a date input from a DATE column. */
export function toDateInput(d: Date | null | undefined) {
  return d ? d.toISOString().slice(0, 10) : "";
}

export function todayIst() {
  return istParts(new Date()).date;
}

/** Start and end of the current IST day as instants. */
export function istDayBounds(date = todayIst()) {
  return { start: new Date(`${date}T00:00:00${IST_OFFSET}`), end: new Date(`${date}T23:59:59.999${IST_OFFSET}`) };
}

export function formatDateTime(d: Date | null | undefined) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short" }).format(d);
}

/** Formats a DATE column (no time zone shift). */
export function formatDate(d: Date | null | undefined) {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", dateStyle: "medium" }).format(d);
}
