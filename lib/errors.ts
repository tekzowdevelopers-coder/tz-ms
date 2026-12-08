import { z } from "zod";

/** Base class for errors that are safe to show to the user. */
export class AppError extends Error {
  constructor(message: string, readonly status: number, readonly details?: unknown) {
    super(message);
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "You do not have permission to perform this action") {
    super(message, 403);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Record not found") {
    super(message, 404);
  }
}

/** A business rule blocked the action, or the user must confirm something first. */
export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(message, 409, details);
  }
}

export class ValidationError extends AppError {
  constructor(readonly fieldErrors: Record<string, string[] | undefined>, message = "Please fix the highlighted fields") {
    super(message, 422, { fieldErrors });
  }
}

export function parseOrThrow<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ValidationError(z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  return parsed.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Rejects malformed IDs before they reach the database (which would otherwise raise a 500). */
export function assertId(...ids: string[]) {
  for (const id of ids) if (typeof id !== "string" || !UUID.test(id)) throw new NotFoundError();
}
