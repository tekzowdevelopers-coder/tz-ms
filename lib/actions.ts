import "server-only";
import { AppError, ValidationError } from "@/lib/errors";

export type FormState =
  | {
      ok?: boolean;
      message?: string;
      error?: string;
      fieldErrors?: Record<string, string[] | undefined>;
      /** Extra data for forms that need a confirmation step (duplicates, parent matches). */
      conflict?: unknown;
      /** Extra result data for the form to display (e.g. share links). */
      data?: unknown;
    }
  | undefined;

/** Turns FormData into a plain object; checkboxes become "on". */
export function formToObject(formData: FormData) {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !k.startsWith("$ACTION")) out[k] = v;
  return out;
}

/** Runs a server-action body and converts known errors into form state. Redirects pass through. */
export async function runAction(fn: () => Promise<FormState | void>): Promise<FormState> {
  try {
    return (await fn()) ?? { ok: true };
  } catch (e) {
    if (e instanceof ValidationError) return { error: e.message, fieldErrors: e.fieldErrors };
    if (e instanceof AppError) return { error: e.message, conflict: e.details };
    throw e;
  }
}
