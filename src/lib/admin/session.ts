import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const sessionCookie = "admin_session";
export const sessionLifetime = 8 * 60 * 60;

export function passwordMatches(password: string, expected: string): boolean {
  if (!expected) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(password), digest(expected));
}

function signature(expires: string, secret: string): string {
  return createHmac("sha256", secret).update(`admin-session-v1:${expires}`).digest("base64url");
}

export function createSession(secret: string, now = Math.floor(Date.now() / 1000)): string {
  const expires = String(now + sessionLifetime);
  return `${expires}.${signature(expires, secret)}`;
}

export function verifySession(
  token: string | undefined,
  secret: string | undefined,
  now = Math.floor(Date.now() / 1000),
): boolean {
  if (!token || !secret || Buffer.byteLength(secret) < 32) return false;
  const match = /^(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match) return false;
  const [, expires, supplied] = match;
  return Number(expires) > now
    && Number(expires) <= now + sessionLifetime
    && timingSafeEqual(Buffer.from(supplied), Buffer.from(signature(expires, secret)));
}
