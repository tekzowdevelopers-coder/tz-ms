import { z } from "zod";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

export const branchSchema = z.object({
  branchCode: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Code must be at least 2 characters")
    .max(20)
    .regex(/^[A-Z0-9-]+$/, "Use letters, numbers and dashes only"),
  branchName: z.string().trim().min(2, "Name is required").max(120),
  address: optionalText(500),
  phone: optionalText(20),
  email: z
    .union([z.literal(""), z.email("Enter a valid email").max(150)])
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  isActive: z.boolean().default(true),
});

export type BranchInput = z.infer<typeof branchSchema>;
