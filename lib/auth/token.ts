// Edge-safe session token helpers (used by proxy.ts and server code).
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "stemhub_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

/** pwv = fingerprint of the password hash: changing or resetting a password signs out every existing session. */
export type SessionPayload = { userId: string; pwv?: string };

export async function passwordVersion(passwordHash: string | null | undefined) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(passwordHash ?? "no-password"));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET must be set to at least 32 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(payload: SessionPayload) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    if (typeof payload.userId !== "string") return null;
    return { userId: payload.userId, pwv: typeof payload.pwv === "string" ? payload.pwv : undefined };
  } catch {
    return null;
  }
}
