import { z } from "zod";
import { normalizePhone } from "@/lib/whatsapp";

/** Optional text input: "" becomes undefined. */
export const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());

export const reqText = (max: number, label: string) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max);

export const optUuid = z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional());

export const phone = z
  .string({ error: "Phone is required" })
  .transform(normalizePhone)
  .pipe(z.string().regex(/^\+?\d{10,15}$/, "Enter a valid phone number (10–15 digits)"));

export const optEmail = z.preprocess((v) => (v === "" ? undefined : v), z.email("Enter a valid email").max(255).optional());

/** "YYYY-MM-DDTHH:mm" from a datetime-local input (interpreted as IST elsewhere). */
export const optDateTimeLocal = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Enter a valid date and time").optional(),
);
export const dateTimeLocal = z.string({ error: "Date and time are required" }).regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Enter a valid date and time");

/** "YYYY-MM-DD" from a date input. */
export const optDate = z.preprocess(
  (v) => (v === "" ? undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date").optional(),
);

export const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
