"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { prisma } from "@/lib/database/prisma";
import { createSession, deleteSession } from "@/lib/auth/session";
import { getCurrentUser, homePathFor } from "@/lib/permissions";

const loginSchema = z.object({
  email: z.email("Enter a valid email").trim().toLowerCase(),
  password: z.string().min(1, "Enter your password"),
  next: z.string().optional(),
});

export type LoginState = { error?: string; email?: string } | undefined;

/** After this many wrong passwords in a row the account is locked for LOCK_MINUTES. */
const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("timing-equaliser-not-a-real-password", 12);

export async function login(_state: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input", email: String(formData.get("email") ?? "") };
  }
  const { email, password, next } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, passwordHash: true, isActive: true, lockedUntil: true, _count: { select: { branchRoles: true } } },
  });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  const locked = !!user?.lockedUntil && user.lockedUntil > new Date();
  if (locked) {
    // Same message whether or not the password was right, so a locked account can't be used to test passwords.
    return { error: `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes or ask your branch admin to reset your password.`, email };
  }
  if (user && user.passwordHash && !ok) {
    // Atomic increment, so parallel guesses can't slip past the limit.
    const [row] = await prisma.$queryRaw<{ failed_login_count: number }[]>`
      UPDATE users
         SET failed_login_count = CASE WHEN locked_until <= now() THEN 1 ELSE failed_login_count + 1 END,
             locked_until = CASE WHEN (CASE WHEN locked_until <= now() THEN 1 ELSE failed_login_count + 1 END) >= ${MAX_FAILED_LOGINS}
                                 THEN now() + make_interval(mins => ${LOCK_MINUTES}::int) ELSE NULL END
       WHERE id = ${user.id}::uuid RETURNING failed_login_count`;
    if (row && row.failed_login_count >= MAX_FAILED_LOGINS) {
      if (row.failed_login_count === MAX_FAILED_LOGINS) {
        await writeAudit(prisma, { userId: user.id, entityType: "user", entityId: user.id, action: "ACCOUNT_LOCKED", newValues: { minutes: LOCK_MINUTES } });
      }
      return { error: `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes or ask your branch admin to reset your password.`, email };
    }
  }
  if (!user || !user.passwordHash || !ok || !user.isActive || user._count.branchRoles === 0) {
    return { error: "Incorrect email or password", email };
  }

  await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  await writeAudit(prisma, { userId: user.id, entityType: "user", entityId: user.id, action: "LOGIN" });
  await createSession(user.id, user.passwordHash);
  // Only allow same-site relative redirects.
  redirect(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  await deleteSession();
  redirect("/login");
}

export type PasswordState = { error?: string; fieldErrors?: Record<string, string[]>; ok?: boolean } | undefined;

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(10, "Use at least 10 characters")
      .max(128, "Use at most 128 characters")
      .regex(/[A-Za-z]/, "Include at least one letter")
      .regex(/[0-9]/, "Include at least one number"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { path: ["confirmPassword"], message: "The passwords don't match" })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ["newPassword"], message: "Choose a password different from the current one" });

/** Changes the signed-in user's password, clears the temporary-password flag and re-issues the session. */
export async function changePassword(_state: PasswordState, formData: FormData): Promise<PasswordState> {
  const me = await getCurrentUser();
  if (!me) redirect("/login");
  const parsed = passwordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Please fix the highlighted fields", fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const d = parsed.data;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true } });
  if (!user.passwordHash || !(await bcrypt.compare(d.currentPassword, user.passwordHash))) {
    return { error: "Please fix the highlighted fields", fieldErrors: { currentPassword: ["That isn't your current password"] } };
  }
  const passwordHash = await bcrypt.hash(d.newPassword, 12);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: me.id }, data: { passwordHash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null } });
    await writeAudit(tx, { userId: me.id, entityType: "user", entityId: me.id, action: "PASSWORD_CHANGE" });
  });
  // Old sessions (other devices) stop working; this one gets a fresh token.
  await createSession(me.id, passwordHash);
  if (me.mustChangePassword) redirect(homePathFor(me));
  return { ok: true };
}
