import "server-only";
import type { Prisma } from "@prisma/client";

/** Atomically returns the next value for a numbering scope (safe under concurrency). */
export async function nextSequence(tx: Prisma.TransactionClient, scope: string): Promise<number> {
  const rows = await tx.$queryRaw<{ last_value: number }[]>`
    INSERT INTO number_sequences (scope, last_value, updated_at) VALUES (${scope}, 1, NOW())
    ON CONFLICT (scope) DO UPDATE SET last_value = number_sequences.last_value + 1, updated_at = NOW()
    RETURNING last_value`;
  return rows[0].last_value;
}

export const pad = (n: number, width: number) => String(n).padStart(width, "0");
