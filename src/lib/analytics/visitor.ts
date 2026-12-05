import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const sessionLifetimeMs = 30 * 60_000;
const visitorLifetimeMs = 90 * 24 * 60 * 60_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function secret() {
  const value = process.env.IP_HASH_SALT;
  if (!value || Buffer.byteLength(value) < 32) throw new Error("Visit identity secret is unavailable.");
  return value;
}
function signature(kind: string, id: string, issued: number) {
  return createHmac("sha256", secret()).update(`portfolio-visit:v1:${kind}:${id}:${issued}`).digest("base64url");
}

function sign(kind: string, id: string, now: number) {
  return `${id}.${now}.${signature(kind, id, now)}`;
}

function verify(kind: string, cookie: string | undefined, now: number, lifetime: number) {
  if (!cookie) return null;
  const [id, stamp, digest, extra] = cookie.split(".");
  const issued = Number(stamp);
  if (extra || !uuid.test(id ?? "") || !Number.isSafeInteger(issued) || issued > now || now - issued >= lifetime || !digest) return null;
  const expected = Buffer.from(signature(kind, id, issued));
  const actual = Buffer.from(digest);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
}

export function newVisitIdentity(visitorCookie?: string, sessionCookie?: string, now = Date.now()) {
  const visitorId = verify("visitor", visitorCookie, now, visitorLifetimeMs) ?? randomUUID();
  const sessionId = verify("session", sessionCookie, now, sessionLifetimeMs) ?? randomUUID();
  return {
    visitorId,
    sessionId,
    visitorCookie: sign("visitor", visitorId, now),
    sessionCookie: sign("session", sessionId, now),
  };
}

export function verifiedVisitorId(cookie: string | undefined, now = Date.now()) {
  return verify("visitor", cookie, now, visitorLifetimeMs);
}
