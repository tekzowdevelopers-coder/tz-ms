import { Prisma } from "@prisma/client";

/**
 * Money is handled as integer paise in application code so sums never drift,
 * and converted to/from Decimal(12,2) only at the database boundary.
 */
export type Paise = number;

export function toPaise(v: Prisma.Decimal | string | number | null | undefined): Paise {
  if (v === null || v === undefined || v === "") return 0;
  const d = v instanceof Prisma.Decimal ? v : new Prisma.Decimal(String(v).replace(/,/g, "").trim());
  return d.mul(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
}

export function toDecimal(p: Paise): Prisma.Decimal {
  return new Prisma.Decimal(p).div(100);
}

/** "12345.5" -> "12345.50" (for inputs). */
export function paiseToInput(p: Paise) {
  return (p / 100).toFixed(2);
}

const INR = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** ₹1,23,456 (paise shown only when present). */
export function formatInr(v: Paise | Prisma.Decimal | string | number) {
  const p = typeof v === "number" ? v : toPaise(v);
  return INR.format(p / 100);
}

/** Plain-ASCII amount for PDFs (standard PDF fonts have no ₹ glyph): "Rs. 1,23,456.00". */
export function formatRs(p: Paise) {
  return `Rs. ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(p / 100)}`;
}

/** Parses a user-typed rupee amount ("1,200", "1200.5") to paise; NaN when invalid. */
export function parseRupees(input: unknown): Paise {
  if (typeof input !== "string" && typeof input !== "number") return NaN;
  const s = String(input).replace(/[,\s₹]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  return toPaise(s);
}

/** Splits a total into `n` whole-rupee parts; the remainder (and any paise) goes on the first. */
export function splitEqual(total: Paise, n: number): Paise[] {
  if (n <= 1) return [total];
  const base = Math.floor(total / n / 100) * 100;
  return [total - base * (n - 1), ...Array(n - 1).fill(base)];
}
